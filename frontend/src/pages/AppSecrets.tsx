// App secrets (plugin app-geheimen): secrets per app and environment for servers, containers and
// scripts. Everything is opened in the browser with the key of your vault; the server stores
// ciphertext. A machine reads with its own token (appsecrets/store.ts makes it, shown once).

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api/client";
import { usePlugins } from "../api/hooks";
import type { VaultStatus } from "../api/types";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { VaultNotEnrolled, VaultUnlock } from "../components/VaultUnlock";
import { formatDate, relative } from "../format";
import { useT } from "../i18n";
import { useVaultKey } from "../notes/session";
import type { UserKey } from "../vault/crypto";
import {
  type AppSummary,
  type EnvSummary,
  type Limits,
  type Machine,
  type OpenEnv,
  type OpenSecret,
  type ReadRow,
  daysLeft,
  machineState,
  masked,
  progress,
} from "../appsecrets/model";
import {
  AddSecretDialog,
  CliCard,
  EditMachineDialog,
  FinishDialog,
  ImportDialog,
  MachineDialog,
  NameDialog,
  QUERY,
  RenameSecretDialog,
  RenewDialog,
  ReplaceDialog,
  RevokeDialog,
  ToReplace,
  TokenBox,
  problem,
  useRun,
} from "../appsecrets/panels";
import {
  confirmIp,
  createApp,
  createEnvironment,
  deleteApp,
  deleteEnvironment,
  deleteMachine,
  deleteSecret,
  loadEnvironment,
  loadOverview,
  loadReads,
  renameApp,
  renameEnvironment,
} from "../appsecrets/store";

const PATH = "/app-geheimen";
const PLUGIN = "app-geheimen";

export function AppSecretsPage() {
  const t = useT();
  const status = useQuery({ queryKey: ["vault"], queryFn: () => api.get<VaultStatus>("/api/v1/me/vault") });
  const { key } = useVaultKey();
  const plugins = usePlugins();
  if (plugins.data && !plugins.data.enabled.includes(PLUGIN))
    return (
      <>
        <PageHeader title={t("appSecrets.title")} subtitle={t("appSecrets.subtitle")} />
        <p className="notice">{t("appSecrets.off")}</p>
      </>
    );
  if (status.isLoading) return <Loading />;
  if (!status.data) return <ErrorBox error={status.error} />;
  if (!status.data.enrolled)
    return <VaultNotEnrolled title={t("appSecrets.title")} subtitle={t("appSecrets.subtitle")} what={t("appSecrets.title")} />;
  if (!key)
    return <VaultUnlock status={status.data} title={t("appSecrets.title")} subtitle={t("appSecrets.subtitle")} intro={t("appSecrets.unlockIntro")} />;
  return <Workspace userKey={key} />;
}

function Workspace({ userKey }: { userKey: UserKey }) {
  const [params] = useSearchParams();
  const overview = useQuery({ queryKey: QUERY, queryFn: loadOverview });
  const envId = params.get("env");
  if (overview.isLoading) return <Loading />;
  if (!overview.data) return <ErrorBox error={overview.error} />;
  return envId ? (
    <Environment key={envId} envId={envId} userKey={userKey} limits={overview.data.limits} />
  ) : (
    <Overview apps={overview.data.apps} userKey={userKey} />
  );
}

// ------------------------------------------------------------------------------- apps and environments

type OverviewDialog = { kind: "app" } | { kind: "renameApp"; app: AppSummary } | { kind: "env"; app: AppSummary } | null;

function Overview({ apps, userKey }: { apps: AppSummary[]; userKey: UserKey }) {
  const t = useT();
  const { lock } = useVaultKey();
  const { run, busy, error } = useRun();
  const [dialog, setDialog] = useState<OverviewDialog>(null);
  return (
    <>
      <PageHeader
        title={t("appSecrets.title")}
        subtitle={t("appSecrets.subtitle")}
        actions={
          <>
            <button className="btn btn-primary" onClick={() => setDialog({ kind: "app" })}>
              {t("appSecrets.app.add")}
            </button>
            <button className="btn btn-ghost" onClick={lock}>
              {t("appSecrets.lock")}
            </button>
          </>
        }
      />
      <ErrorBox error={error} />
      {apps.length === 0 && (
        <Card title={t("appSecrets.start.title")}>
          <ol className="steps">
            <li>{t("appSecrets.start.one")}</li>
            <li>{t("appSecrets.start.two")}</li>
            <li>{t("appSecrets.start.three")}</li>
          </ol>
          <p className="muted small">{t("appSecrets.start.encrypted")}</p>
        </Card>
      )}
      {apps.map((app) => (
        <Card
          key={app.id}
          title={app.name}
          actions={
            <div className="row">
              <button className="btn" onClick={() => setDialog({ kind: "env", app })}>
                {t("appSecrets.env.add")}
              </button>
              <button className="btn btn-ghost" onClick={() => setDialog({ kind: "renameApp", app })}>
                {t("appSecrets.rename")}
              </button>
              <button
                className="btn btn-ghost btn-danger-text"
                disabled={busy}
                onClick={() => confirm(t("appSecrets.app.deleteAsk", { name: app.name, count: app.environments.length })) && void run(() => deleteApp(app.id))}
              >
                {t("appSecrets.delete")}
              </button>
            </div>
          }
        >
          {app.environments.length === 0 ? (
            <Empty>{t("appSecrets.env.none")}</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("appSecrets.env.environment")}</th>
                    <th>{t("appSecrets.tabs.secrets")}</th>
                    <th>{t("appSecrets.tabs.machines")}</th>
                    <th>
                      <span className="sr-only">{t("appSecrets.env.attention")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {app.environments.map((env) => (
                    <EnvRow key={env.id} env={env} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}
      <CliCard />
      {dialog?.kind === "app" && (
        <NameDialog
          title={t("appSecrets.app.add")}
          label={t("appSecrets.app.name")}
          hint={t("appSecrets.app.nameHint")}
          submit={t("appSecrets.app.addShort")}
          onSubmit={createApp}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "renameApp" && (
        <NameDialog
          title={t("appSecrets.app.rename", { name: dialog.app.name })}
          label={t("appSecrets.app.name")}
          initial={dialog.app.name}
          submit={t("common.save")}
          onSubmit={(name) => renameApp(dialog.app.id, name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "env" && (
        <NameDialog
          title={t("appSecrets.env.addTo", { app: dialog.app.name })}
          label={t("appSecrets.env.name")}
          hint={t("appSecrets.env.nameHint")}
          submit={t("appSecrets.env.addShort")}
          onSubmit={(name) => createEnvironment(dialog.app.id, name, userKey)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

function EnvRow({ env }: { env: EnvSummary }) {
  const t = useT();
  return (
    <tr>
      <td>
        <Link to={`${PATH}?env=${env.id}`}>{env.name}</Link>
      </td>
      <td>{env.secrets}</td>
      <td>{env.machines}</td>
      <td className="right">
        {env.new_ips > 0 && <Badge tone="warn">{t("appSecrets.env.newIps", { count: env.new_ips })}</Badge>}{" "}
        {env.replacing > 0 && <Badge tone="info">{t("appSecrets.env.replacing", { count: env.replacing })}</Badge>}
      </td>
    </tr>
  );
}

// ------------------------------------------------------------------------------- one environment

const TABS = ["secrets", "machines", "activity"] as const;
type Tab = (typeof TABS)[number];

function Environment({ envId, userKey, limits }: { envId: string; userKey: UserKey; limits: Limits }) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  // Opened secrets stay out of the cache: gone as soon as this page closes or the vault locks.
  const q = useQuery({ queryKey: [...QUERY, "env", envId], queryFn: () => loadEnvironment(envId, userKey), gcTime: 0 });
  const { run, busy, error } = useRun();
  const [renaming, setRenaming] = useState(false);
  const wanted = params.get("tab") as Tab | null;
  const tab: Tab = wanted && TABS.includes(wanted) ? wanted : "secrets";
  const back = <Link to={PATH}>{t("appSecrets.back")}</Link>;

  if (q.isLoading) return <Loading />;
  const env = q.data;
  if (!env)
    return (
      <>
        <PageHeader title={t("appSecrets.title")} subtitle={back} />
        <ErrorBox error={problem(q.error, t)} />
      </>
    );
  const alerts = env.machines.filter((m) => m.new_ip && m.status !== "revoked");
  const goTo = (next: Tab) => setParams({ env: envId, ...(next === "secrets" ? {} : { tab: next }) }, { replace: true });
  return (
    <>
      <PageHeader
        title={`${env.app_name} / ${env.name}`}
        subtitle={back}
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => setRenaming(true)}>
              {t("appSecrets.rename")}
            </button>
            <button
              className="btn btn-ghost btn-danger-text"
              disabled={busy}
              onClick={() =>
                confirm(t("appSecrets.env.deleteAsk", { name: env.name, secrets: env.secrets.length, machines: env.machines.length })) &&
                void run(() => deleteEnvironment(env.id)).then((ok) => ok && setParams({}, { replace: true }))
              }
            >
              {t("appSecrets.delete")}
            </button>
          </>
        }
      />
      <ErrorBox error={error} />
      {env.broken.length > 0 && <p className="error-box">{t("appSecrets.errors.broken", { count: env.broken.length })}</p>}
      {alerts.map((m) => (
        <NewIpNotice key={m.id} machine={m} />
      ))}
      <nav className="tabs" aria-label={t("appSecrets.tabs.label")}>
        {TABS.map((name) => (
          <button key={name} className={name === tab ? "tab active link-btn" : "tab link-btn"} aria-current={name === tab ? "page" : undefined} onClick={() => goTo(name)}>
            {t(`appSecrets.tabs.${name}`)}
            {name === "secrets" && ` (${env.secrets.length})`}
            {name === "machines" && ` (${env.machines.length})`}
          </button>
        ))}
      </nav>
      {tab === "secrets" && <Secrets env={env} limits={limits} />}
      {tab === "machines" && <Machines env={env} limits={limits} />}
      {tab === "activity" && <Activity env={env} />}
      {renaming && (
        <NameDialog
          title={t("appSecrets.env.rename", { name: env.name })}
          label={t("appSecrets.env.name")}
          initial={env.name}
          submit={t("common.save")}
          onSubmit={(name) => renameEnvironment(env.id, name)}
          onClose={() => setRenaming(false)}
        />
      )}
    </>
  );
}

/** A machine read from an address it never used before: the owner says it is fine, or revokes. */
function NewIpNotice({ machine }: { machine: Machine }) {
  const t = useT();
  const { run, busy, error } = useRun();
  return (
    <div className="warn-box" role="alert">
      <ErrorBox error={error} />
      <p>
        <b>{t("appSecrets.newIp.title", { name: machine.name })}</b>{" "}
        {t("appSecrets.newIp.text", { ip: machine.new_ip ?? "", when: relative(machine.new_ip_at) })}
      </p>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => void run(() => confirmIp(machine.id))}>
          {t("appSecrets.newIp.confirm")}
        </button>
        <span className="small">{t("appSecrets.newIp.otherwise")}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------- secrets

type SecretDialog =
  | { kind: "add" }
  | { kind: "import" }
  | { kind: "replace"; secret: OpenSecret }
  | { kind: "finish"; secret: OpenSecret }
  | { kind: "rename"; secret: OpenSecret }
  | null;

function Secrets({ env, limits }: { env: OpenEnv; limits: Limits }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [dialog, setDialog] = useState<SecretDialog>(null);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const toggle = (id: string) => {
    const next = new Set(shown);
    if (!next.delete(id)) next.add(id);
    setShown(next);
  };
  // A dialog works with the secret as it is now, also after the list reloaded.
  const current = (s: OpenSecret) => env.secrets.find((x) => x.id === s.id);
  const full = env.secrets.length >= limits.max_secrets;
  return (
    <Card
      title={t("appSecrets.tabs.secrets")}
      actions={
        <div className="row">
          <button className="btn btn-primary" disabled={full} onClick={() => setDialog({ kind: "add" })}>
            {t("appSecrets.secret.add")}
          </button>
          <button className="btn" disabled={full} onClick={() => setDialog({ kind: "import" })}>
            {t("appSecrets.import.open")}
          </button>
        </div>
      }
    >
      <ErrorBox error={error} />
      {env.secrets.length === 0 ? (
        <Empty>{t("appSecrets.secret.none")}</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("appSecrets.secret.name")}</th>
                <th>{t("appSecrets.secret.value")}</th>
                <th>{t("appSecrets.secret.changed")}</th>
                <th>
                  <span className="sr-only">{t("appSecrets.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {env.secrets.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className="mono">{s.name}</span>
                    {s.previous && <Replacing env={env} secret={s} onFinish={() => setDialog({ kind: "finish", secret: s })} />}
                  </td>
                  <td>
                    <code className="mono" style={{ wordBreak: "break-all", whiteSpace: "pre-wrap" }}>
                      {shown.has(s.id) ? s.current.value || t("appSecrets.secret.empty") : masked(s.current.value)}
                    </code>{" "}
                    <span className="nowrap">
                      <button className="btn btn-ghost small" onClick={() => toggle(s.id)} aria-label={t(shown.has(s.id) ? "appSecrets.secret.hideOf" : "appSecrets.secret.showOf", { name: s.name })}>
                        {shown.has(s.id) ? t("appSecrets.secret.hide") : t("appSecrets.secret.show")}
                      </button>
                      <button
                        className="btn btn-ghost small"
                        aria-label={t("appSecrets.secret.copyOf", { name: s.name })}
                        onClick={() => void navigator.clipboard?.writeText(s.current.value).then(() => setCopied(s.id))}
                      >
                        {copied === s.id ? t("common.copied") : t("common.copy")}
                      </button>
                    </span>
                  </td>
                  <td className="small">
                    {t("appSecrets.secret.version", { n: s.current.version })} · {relative(s.current.created_at)}
                  </td>
                  <td className="right nowrap">
                    <button className="btn btn-ghost" onClick={() => setDialog({ kind: "replace", secret: s })}>
                      {t("appSecrets.replace.open")}
                    </button>
                    <button className="btn btn-ghost" onClick={() => setDialog({ kind: "rename", secret: s })}>
                      {t("appSecrets.rename")}
                    </button>
                    <button
                      className="btn btn-ghost btn-danger-text"
                      disabled={busy}
                      aria-label={t("appSecrets.secret.deleteOf", { name: s.name })}
                      onClick={() => confirm(t("appSecrets.secret.deleteAsk", { name: s.name })) && void run(() => deleteSecret(s.id))}
                    >
                      {t("appSecrets.delete")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">{t("appSecrets.secret.footer")}</p>
      {dialog?.kind === "add" && <AddSecretDialog env={env} onClose={() => setDialog(null)} />}
      {dialog?.kind === "import" && <ImportDialog env={env} limit={limits.max_secrets} onClose={() => setDialog(null)} />}
      {dialog?.kind === "replace" && <ReplaceDialog env={env} secret={current(dialog.secret) ?? dialog.secret} onClose={() => setDialog(null)} />}
      {dialog?.kind === "finish" && <FinishDialog env={env} secret={current(dialog.secret) ?? dialog.secret} onClose={() => setDialog(null)} />}
      {dialog?.kind === "rename" && <RenameSecretDialog env={env} secret={current(dialog.secret) ?? dialog.secret} onClose={() => setDialog(null)} />}
    </Card>
  );
}

/** While a value is being replaced: the old one still works, and who already has the new one. */
function Replacing({ env, secret, onFinish }: { env: OpenEnv; secret: OpenSecret; onFinish: () => void }) {
  const t = useT();
  const all = progress(secret, env.machines);
  const done = all.filter((p) => p.state === "new").length;
  return (
    <div className="info-box small" style={{ marginTop: 6 }}>
      <p>
        <Badge tone="info">{t("appSecrets.replace.badge")}</Badge> {t("appSecrets.replace.status", { done, total: all.length })}
      </p>
      {all.length > 0 && (
        <ul aria-label={t("appSecrets.replace.machines", { name: secret.name })}>
          {all.map((p) => (
            <li key={p.machine.id}>
              <b>{p.machine.name}</b>:{" "}
              {p.state === "new"
                ? t("appSecrets.progress.new")
                : p.state === "never"
                  ? t("appSecrets.progress.never")
                  : t("appSecrets.progress.old", { when: relative(p.machine.last_read_at) })}
            </li>
          ))}
        </ul>
      )}
      <button className="btn small" onClick={onFinish}>
        {t("appSecrets.finish.open")}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------- machines

type MachineDialogState =
  | { kind: "add" }
  | { kind: "edit"; machine: Machine }
  | { kind: "renew"; machine: Machine }
  | { kind: "revoke"; machine: Machine }
  | null;

const STATE_TONE = { active: "good", expiring: "warn", expired: "bad", revoked: "neutral" } as const;

function Machines({ env, limits }: { env: OpenEnv; limits: Limits }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [dialog, setDialog] = useState<MachineDialogState>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const current = (m: Machine) => env.machines.find((x) => x.id === m.id) ?? m;
  return (
    <>
      {issued && <TokenBox env={env} machine={issued.name} token={issued.token} onDone={() => setIssued(null)} />}
      <Card
        title={t("appSecrets.tabs.machines")}
        actions={
          <button className="btn btn-primary" disabled={env.machines.length >= limits.max_machines} onClick={() => setDialog({ kind: "add" })}>
            {t("appSecrets.machine.add")}
          </button>
        }
      >
        <ErrorBox error={error} />
        {env.machines.length === 0 ? (
          <Empty>{t("appSecrets.machine.none")}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("appSecrets.machine.machine")}</th>
                  <th>{t("appSecrets.machine.reads")}</th>
                  <th>{t("appSecrets.machine.expires")}</th>
                  <th>{t("appSecrets.machine.lastRead")}</th>
                  <th>
                    <span className="sr-only">{t("appSecrets.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {env.machines.map((m) => {
                  const state = machineState(m);
                  const revoked = m.status === "revoked";
                  return (
                    <tr key={m.id}>
                      <td>
                        {m.name} <Badge tone={STATE_TONE[state]}>{t(`appSecrets.state.${state}`)}</Badge>
                        {m.allowed_networks.length > 0 && (
                          <div className="muted small">{t("appSecrets.machine.onlyFrom", { networks: m.allowed_networks.join(", ") })}</div>
                        )}
                        {revoked && (
                          <div className="small">
                            <button className="link-btn" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                              {t("appSecrets.revoke.show")}
                            </button>
                            {open === m.id && <ToReplace env={env} machine={m} />}
                          </div>
                        )}
                      </td>
                      <td>{m.all_secrets ? t("appSecrets.machine.allSecrets") : t("appSecrets.machine.someSecrets", { count: m.secret_ids.length })}</td>
                      <td className="small">
                        {revoked ? (
                          t("appSecrets.machine.revokedOn", { when: formatDate(m.revoked_at) })
                        ) : (
                          <>
                            {formatDate(m.expires_at)}
                            {state === "expiring" && <div className="error-text">{t("appSecrets.machine.daysLeft", { count: daysLeft(m) })}</div>}
                          </>
                        )}
                      </td>
                      <td className="small">
                        {m.last_read_at ? t("appSecrets.machine.readFrom", { when: relative(m.last_read_at), ip: m.last_ip ?? "?" }) : t("appSecrets.machine.notYet")}
                      </td>
                      <td className="right nowrap">
                        {!revoked && (
                          <>
                            <button className="btn btn-ghost" onClick={() => setDialog({ kind: "edit", machine: m })}>
                              {t("appSecrets.machine.editShort")}
                            </button>
                            <button className="btn btn-ghost" onClick={() => setDialog({ kind: "renew", machine: m })}>
                              {t("appSecrets.machine.renew")}
                            </button>
                            <button className="btn btn-ghost btn-danger-text" aria-label={t("appSecrets.revoke.of", { name: m.name })} onClick={() => setDialog({ kind: "revoke", machine: m })}>
                              {t("appSecrets.revoke.open")}
                            </button>
                          </>
                        )}
                        {revoked && (
                          <button
                            className="btn btn-ghost btn-danger-text"
                            disabled={busy}
                            onClick={() => confirm(t("appSecrets.machine.deleteAsk", { name: m.name })) && void run(() => deleteMachine(m.id))}
                          >
                            {t("appSecrets.delete")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">{t("appSecrets.machine.footer")}</p>
      </Card>
      <CliCard />
      {dialog?.kind === "add" && (
        <MachineDialog
          env={env}
          defaultDays={limits.default_expires_days}
          onCreated={(name, token) => setIssued({ name, token })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "edit" && <EditMachineDialog env={env} machine={current(dialog.machine)} onClose={() => setDialog(null)} />}
      {dialog?.kind === "renew" && <RenewDialog env={env} machine={current(dialog.machine)} defaultDays={limits.default_expires_days} onClose={() => setDialog(null)} />}
      {dialog?.kind === "revoke" && <RevokeDialog env={env} machine={current(dialog.machine)} onClose={() => setDialog(null)} />}
    </>
  );
}

// ------------------------------------------------------------------------------- activity

const OUTCOME_TONE = { ok: "good", revoked: "bad", expired: "bad", ip: "bad" } as const;

/** What a machine got at a read: the names with the version of each value. */
function readSecrets(row: ReadRow, env: OpenEnv): string {
  const names = new Map(env.secrets.map((s) => [s.id, s.name]));
  return Object.entries(row.versions)
    .map(([id, version]) => `${names.get(id) ?? "?"} v${version}`)
    .sort()
    .join(", ");
}

function Activity({ env }: { env: OpenEnv }) {
  const t = useT();
  const [machine, setMachine] = useState("");
  const q = useQuery({ queryKey: [...QUERY, "reads", env.id, machine], queryFn: () => loadReads(env.id, machine || undefined) });
  const names = new Map(env.machines.map((m) => [m.id, m.name]));
  const rows = q.data ?? [];
  return (
    <Card
      title={t("appSecrets.tabs.activity")}
      actions={
        <label className="row small">
          <span>{t("appSecrets.machine.machine")}</span>
          <select value={machine} onChange={(e) => setMachine(e.target.value)}>
            <option value="">{t("appSecrets.activity.all")}</option>
            {env.machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <ErrorBox error={q.error} />
      {q.isLoading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t("appSecrets.activity.none")}</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("appSecrets.activity.when")}</th>
                <th>{t("appSecrets.machine.machine")}</th>
                <th>{t("appSecrets.activity.address")}</th>
                <th>{t("appSecrets.activity.result")}</th>
                <th>{t("appSecrets.activity.what")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small">
                    {formatDate(r.last_at)}
                    {r.count > 1 && <div className="muted">{t("appSecrets.activity.times", { count: r.count, since: formatDate(r.first_at) })}</div>}
                  </td>
                  <td>{names.get(r.machine_id) ?? t("appSecrets.activity.gone")}</td>
                  <td className="mono small">{r.ip ?? "?"}</td>
                  <td>
                    <Badge tone={OUTCOME_TONE[r.outcome] ?? "neutral"}>{t(`appSecrets.outcome.${r.outcome}`)}</Badge>
                  </td>
                  <td className="small">
                    {r.outcome === "ok" ? (
                      <details>
                        <summary>{t("appSecrets.activity.secrets", { count: Object.keys(r.versions).length })}</summary>
                        <span className="mono">{readSecrets(r, env)}</span>
                      </details>
                    ) : (
                      t("appSecrets.activity.nothing")
                    )}
                    {r.client && <div className="muted">{r.client}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">{t("appSecrets.activity.footer")}</p>
    </Card>
  );
}
