// App secrets: the dialogs of the page (add, replace, rename, import a .env, machines and their token).

import { type FormEvent, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { Checksums, releaseFiles, useRelease } from "../components/downloads";
import { Badge, Card, ErrorBox, Modal } from "../components/ui";
import { relative } from "../format";
import { useT } from "../i18n";
import { SecretsCryptoError } from "./crypto";
import { parseEnv } from "./dotenv";
import {
  type ImportRow,
  type Machine,
  type OpenEnv,
  type OpenSecret,
  behind,
  masked,
  planImport,
  readable,
  splitNetworks,
  validName,
} from "./model";
import {
  CLI_DIR,
  CLI_FILE,
  type MachineChoice,
  ValueTooLargeError,
  addSecrets,
  createMachine,
  finishReplace,
  renameSecret,
  replaceSecret,
  revokeMachine,
  updateMachine,
} from "./store";

export const QUERY = ["app-secrets"] as const;

type T = ReturnType<typeof useT>;

/** An error in words: what the crypto and the limits throw has no text of its own. */
export function problem(err: unknown, t: T): unknown {
  if (err instanceof ValueTooLargeError) return new Error(t("appSecrets.errors.valueTooLarge"));
  if (err instanceof SecretsCryptoError) return new Error(t("appSecrets.errors.damaged"));
  return err;
}

/**
 * Runs one change at a time and reloads what the page shows afterwards. After "changed in the meantime"
 * (409) the page reloads too, so a second try works with what is there now.
 */
export function useRun() {
  const qc = useQueryClient();
  const t = useT();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      setError(null);
      try {
        await fn();
        await qc.invalidateQueries({ queryKey: QUERY });
        return true;
      } catch (err) {
        setError(problem(err, t));
        if (err instanceof ApiError && err.status === 409) void qc.invalidateQueries({ queryKey: QUERY });
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [qc, t],
  );
  return { run, busy, error };
}

function Buttons({ busy, submit, onClose, danger = false, disabled = false }: { busy: boolean; submit: string; onClose: () => void; danger?: boolean; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="row">
      <button className={danger ? "btn btn-danger" : "btn btn-primary"} disabled={busy || disabled}>
        {busy ? t("common.busy") : submit}
      </button>
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        {t("common.cancel")}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------- a name

/** One name: a new app or environment, or another name for one. */
export function NameDialog({
  title,
  label,
  hint,
  initial = "",
  submit,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  hint?: ReactNode;
  initial?: string;
  submit: string;
  onSubmit: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { run, busy, error } = useRun();
  const [name, setName] = useState(initial);
  return (
    <Modal title={title} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => onSubmit(name.trim())).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <label className="field">
          <span>{label}</span>
          <input autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {hint && <p className="muted small">{hint}</p>}
        <Buttons busy={busy} submit={submit} onClose={onClose} disabled={!name.trim()} />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------- secrets

function NameField({ value, onChange, taken }: { value: string; onChange: (v: string) => void; taken: boolean }) {
  const t = useT();
  const bad = value !== "" && !validName(value);
  return (
    <label className="field">
      <span>{t("appSecrets.secret.name")}</span>
      <input
        autoFocus
        required
        className="mono"
        maxLength={128}
        spellCheck={false}
        autoCapitalize="characters"
        placeholder="DATABASE_URL"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {bad && <span className="error-text small">{t("appSecrets.secret.nameRule")}</span>}
      {taken && <span className="error-text small">{t("appSecrets.secret.nameTaken")}</span>}
    </label>
  );
}

function ValueField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea className="mono" rows={3} spellCheck={false} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function AddSecretDialog({ env, onClose }: { env: OpenEnv; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const taken = env.secrets.some((s) => s.name === name);
  const all = env.machines.filter((m) => m.status !== "revoked" && m.all_secrets).length;
  const some = env.machines.filter((m) => m.status !== "revoked" && !m.all_secrets).length;
  return (
    <Modal title={t("appSecrets.secret.add")} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => addSecrets(env, [{ name, value }])).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <NameField value={name} onChange={setName} taken={taken} />
        <ValueField value={value} onChange={setValue} label={t("appSecrets.secret.value")} />
        <p className="muted small">
          {t("appSecrets.secret.addHint")}
          {all > 0 && ` ${t("appSecrets.secret.addAll", { count: all })}`}
          {some > 0 && ` ${t("appSecrets.secret.addSome", { count: some })}`}
        </p>
        <Buttons busy={busy} submit={t("appSecrets.secret.addShort")} onClose={onClose} disabled={!validName(name) || taken} />
      </form>
    </Modal>
  );
}

export function ReplaceDialog({ env, secret, onClose }: { env: OpenEnv; secret: OpenSecret; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [value, setValue] = useState("");
  return (
    <Modal title={t("appSecrets.replace.title", { name: secret.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => replaceSecret(env, secret, value)).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <p className="small">{t("appSecrets.replace.intro")}</p>
        <ValueField value={value} onChange={setValue} label={t("appSecrets.replace.newValue")} />
        {secret.previous && <p className="warn-box small">{t("appSecrets.replace.alreadyReplacing")}</p>}
        <Buttons busy={busy} submit={t("appSecrets.replace.submit")} onClose={onClose} disabled={value === secret.current.value} />
      </form>
    </Modal>
  );
}

/** Removing the old value: says who still has it, because for those machines it is the only one they know. */
export function FinishDialog({ env, secret, onClose }: { env: OpenEnv; secret: OpenSecret; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const late = behind(secret, env.machines);
  return (
    <Modal title={t("appSecrets.finish.title", { name: secret.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => finishReplace(secret.id)).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <p className="small">{t("appSecrets.finish.intro")}</p>
        {late.length > 0 ? (
          <div className="warn-box small">
            <p>{t("appSecrets.finish.behind", { count: late.length })}</p>
            <ul>
              {late.map((p) => (
                <li key={p.machine.id}>
                  <b>{p.machine.name}</b>: {p.state === "never" ? t("appSecrets.progress.never") : t("appSecrets.progress.old", { when: relative(p.machine.last_read_at) })}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="info-box small">{t("appSecrets.finish.allNew")}</p>
        )}
        <Buttons busy={busy} submit={t("appSecrets.finish.submit")} onClose={onClose} danger={late.length > 0} />
      </form>
    </Modal>
  );
}

export function RenameSecretDialog({ env, secret, onClose }: { env: OpenEnv; secret: OpenSecret; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [name, setName] = useState(secret.name);
  const taken = name !== secret.name && env.secrets.some((s) => s.name === name);
  return (
    <Modal title={t("appSecrets.secret.rename", { name: secret.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => renameSecret(env, secret, name)).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <NameField value={name} onChange={setName} taken={taken} />
        <p className="warn-box small">{t("appSecrets.secret.renameHint")}</p>
        <Buttons busy={busy} submit={t("common.save")} onClose={onClose} disabled={!validName(name) || taken || name === secret.name} />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------- import

const PROBLEMS = ["noEquals", "badName", "unclosedQuote", "afterQuote", "duplicate"] as const;

/** An existing .env: paste it or choose the file. Nothing is sent before you saw what it would do. */
export function ImportDialog({ env, limit, onClose }: { env: OpenEnv; limit: number; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [text, setText] = useState("");
  const [replace, setReplace] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<{ added: number; replaced: number } | null>(null);
  const parsed = useMemo(() => parseEnv(text), [text]);
  const rows = useMemo(() => planImport(parsed.entries, env.secrets), [parsed, env.secrets]);
  const fresh = rows.filter((r) => r.state === "new");
  const differs = rows.filter((r) => r.state === "differs");
  const same = rows.filter((r) => r.state === "same").length;
  const chosen = differs.filter((r) => replace.has(r.name));
  const room = limit - env.secrets.length;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const added = fresh.length ? await addSecrets(env, fresh, true) : 0;
      let replaced = 0;
      for (const row of chosen) {
        const secret = env.secrets.find((s) => s.id === row.secretId);
        if (!secret) continue;
        await replaceSecret(env, secret, row.value);
        replaced++;
      }
      setDone({ added, replaced });
    });
  };

  const state = (row: ImportRow) =>
    row.state === "new" ? (
      <Badge tone="good">{t("appSecrets.import.new")}</Badge>
    ) : row.state === "same" ? (
      <Badge>{t("appSecrets.import.same")}</Badge>
    ) : (
      <label className="check small">
        <input
          type="checkbox"
          checked={replace.has(row.name)}
          onChange={(e) => {
            const next = new Set(replace);
            if (e.target.checked) next.add(row.name);
            else next.delete(row.name);
            setReplace(next);
          }}
        />
        {t("appSecrets.import.replace")}
      </label>
    );

  if (done)
    return (
      <Modal title={t("appSecrets.import.title")} open onClose={onClose}>
        <p className="info-box">{t("appSecrets.import.done", { added: done.added, replaced: done.replaced })}</p>
        <p className="small">{t("appSecrets.import.after")}</p>
        <button className="btn btn-primary" onClick={onClose}>
          {t("common.close")}
        </button>
      </Modal>
    );

  return (
    <Modal title={t("appSecrets.import.title")} open onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBox error={error} />
        <p className="small">{t("appSecrets.import.intro")}</p>
        <label className="field">
          <span>{t("appSecrets.import.file")}</span>
          <input
            type="file"
            accept=".env,.txt,text/plain"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void file.text().then(setText);
            }}
          />
        </label>
        <label className="field">
          <span>{t("appSecrets.import.paste")}</span>
          <textarea className="mono" rows={6} spellCheck={false} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={"DATABASE_URL=postgres://…\nAPI_KEY=…"} />
        </label>
        {parsed.problems.length > 0 && (
          <div className="warn-box small">
            <p>{t("appSecrets.import.problems", { count: parsed.problems.length })}</p>
            <ul>
              {parsed.problems.map((p, i) => (
                <li key={i}>
                  {t("appSecrets.import.line", { line: p.line })}: {PROBLEMS.includes(p.code) ? t(`appSecrets.import.problem.${p.code}`, { name: p.name ?? "" }) : p.code}
                </li>
              ))}
            </ul>
          </div>
        )}
        {rows.length > 0 && (
          <>
            <p className="small">
              {t("appSecrets.import.summary", { fresh: fresh.length, differs: differs.length, same })}
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("appSecrets.secret.name")}</th>
                    <th>{t("appSecrets.secret.value")}</th>
                    <th>{t("appSecrets.import.what")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name}>
                      <td className="mono">{r.name}</td>
                      <td className="mono muted">{masked(r.value)}</td>
                      <td>{state(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {fresh.length > room && <p className="error-box small">{t("appSecrets.import.tooMany", { limit })}</p>}
        <Buttons
          busy={busy}
          submit={t("appSecrets.import.submit", { count: fresh.length + chosen.length })}
          onClose={onClose}
          disabled={fresh.length + chosen.length === 0 || fresh.length > room}
        />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------- machines

const DAYS = [30, 90, 180, 365] as const;

function AccessFields({
  env,
  all,
  ids,
  onAll,
  onIds,
}: {
  env: OpenEnv;
  all: boolean;
  ids: Set<string>;
  onAll: (v: boolean) => void;
  onIds: (v: Set<string>) => void;
}) {
  const t = useT();
  return (
    <fieldset className="fieldset">
      <legend>{t("appSecrets.machine.access")}</legend>
      <label className="check">
        <input type="radio" name="vx-access" checked={all} onChange={() => onAll(true)} />
        {t("appSecrets.machine.accessAll")}
      </label>
      <label className="check">
        <input type="radio" name="vx-access" checked={!all} onChange={() => onAll(false)} />
        {t("appSecrets.machine.accessChosen")}
      </label>
      {!all &&
        (env.secrets.length ? (
          <div className="stack" style={{ maxHeight: 220, overflowY: "auto", marginTop: 6 }}>
            {env.secrets.map((s) => (
              <label key={s.id} className="check small mono">
                <input
                  type="checkbox"
                  checked={ids.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(ids);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    onIds(next);
                  }}
                />
                {s.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="muted small">{t("appSecrets.machine.noSecretsYet")}</p>
        ))}
    </fieldset>
  );
}

function NetworksField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <label className="field">
      <span>{t("appSecrets.machine.networks")}</span>
      <textarea className="mono" rows={2} spellCheck={false} placeholder={"192.168.1.20\n10.0.0.0/24"} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="muted small">{t("appSecrets.machine.networksHint")}</span>
    </label>
  );
}

/** A new machine. Its token goes to the page, which shows it once (TokenBox). */
export function MachineDialog({
  env,
  defaultDays,
  onCreated,
  onClose,
}: {
  env: OpenEnv;
  defaultDays: number;
  onCreated: (name: string, token: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [name, setName] = useState("");
  const [all, setAll] = useState(true);
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [days, setDays] = useState(DAYS.includes(defaultDays as (typeof DAYS)[number]) ? defaultDays : 365);
  const [networks, setNetworks] = useState("");
  const taken = env.machines.some((m) => m.name === name.trim());
  return (
    <Modal title={t("appSecrets.machine.add")} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const choice: MachineChoice = { name: name.trim(), allSecrets: all, secretIds: [...ids], days, networks: splitNetworks(networks) };
          void run(async () => onCreated(choice.name, (await createMachine(env, choice)).token)).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <label className="field">
          <span>{t("appSecrets.machine.name")}</span>
          <input autoFocus required maxLength={100} placeholder="web-1" value={name} onChange={(e) => setName(e.target.value)} />
          {taken && <span className="error-text small">{t("appSecrets.machine.nameTaken")}</span>}
        </label>
        <AccessFields env={env} all={all} ids={ids} onAll={setAll} onIds={setIds} />
        <label className="field">
          <span>{t("appSecrets.machine.valid")}</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {t("appSecrets.machine.days", { count: d })}
              </option>
            ))}
          </select>
        </label>
        <NetworksField value={networks} onChange={setNetworks} />
        <p className="muted small">{t("appSecrets.machine.addHint")}</p>
        <Buttons busy={busy} submit={t("appSecrets.machine.addShort")} onClose={onClose} disabled={!name.trim() || taken || (!all && ids.size === 0)} />
      </form>
    </Modal>
  );
}

/** What to type on the machine; the same lines with or without a real token in them. */
export function commands(server: string, token: string): string {
  return [
    `export VAULTX_SECRETS_URL=${server}`,
    `export VAULTX_SECRETS_TOKEN=${token}`,
    "",
    `node ${CLI_FILE} run -- ./start-my-app`,
    `node ${CLI_FILE} env --out .env`,
    `node ${CLI_FILE} get DATABASE_URL`,
  ].join("\n");
}

/**
 * The token of a new machine, once. In the page and not in a dialog: a dialog closes on Escape, and
 * this cannot be shown again.
 */
export function TokenBox({ env, machine, token, onDone }: { env: OpenEnv; machine: string; token: string; onDone: () => void }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <section className="info-box" aria-label={t("appSecrets.token.title", { name: machine })}>
      <p>
        <b>{t("appSecrets.token.title", { name: machine })}.</b> <b>{t("appSecrets.token.copyNow")}</b> {t("appSecrets.token.copyNowText")}
      </p>
      <code className="mono recovery-code" data-testid="machine-token">
        {token}
      </code>{" "}
      <button className="btn btn-ghost small" onClick={() => void navigator.clipboard?.writeText(token).then(() => setCopied(true))}>
        {copied ? t("common.copied") : t("common.copy")}
      </button>
      <p className="small">{t("appSecrets.token.use", { app: env.app_name, environment: env.name })}</p>
      <pre className="command small mono">{commands(window.location.origin, token)}</pre>
      <p className="small">{t("appSecrets.token.file")}</p>
      <button className="btn" onClick={onDone}>
        {t("appSecrets.token.saved")}
      </button>
    </section>
  );
}

export function EditMachineDialog({ env, machine, onClose }: { env: OpenEnv; machine: Machine; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [name, setName] = useState(machine.name);
  const [all, setAll] = useState(machine.all_secrets);
  const [ids, setIds] = useState<Set<string>>(new Set(machine.secret_ids));
  const [networks, setNetworks] = useState(machine.allowed_networks.join("\n"));
  const taken = env.machines.some((m) => m.id !== machine.id && m.name === name.trim());
  const sameAccess = all === machine.all_secrets && (all || (ids.size === machine.secret_ids.length && machine.secret_ids.every((id) => ids.has(id))));
  const nets = splitNetworks(networks);
  const sameNets = nets.length === machine.allowed_networks.length && nets.every((n) => machine.allowed_networks.includes(n));
  return (
    <Modal title={t("appSecrets.machine.edit", { name: machine.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            updateMachine(env, machine, {
              name: name.trim() !== machine.name ? name.trim() : undefined,
              networks: sameNets ? undefined : nets,
              access: sameAccess ? undefined : { allSecrets: all, secretIds: [...ids] },
            }),
          ).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <label className="field">
          <span>{t("appSecrets.machine.name")}</span>
          <input autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          {taken && <span className="error-text small">{t("appSecrets.machine.nameTaken")}</span>}
        </label>
        <AccessFields env={env} all={all} ids={ids} onAll={setAll} onIds={setIds} />
        <NetworksField value={networks} onChange={setNetworks} />
        <p className="muted small">{t("appSecrets.machine.editHint")}</p>
        <Buttons
          busy={busy}
          submit={t("common.save")}
          onClose={onClose}
          disabled={!name.trim() || taken || (!all && ids.size === 0) || (name.trim() === machine.name && sameAccess && sameNets)}
        />
      </form>
    </Modal>
  );
}

export function RenewDialog({ env, machine, defaultDays, onClose }: { env: OpenEnv; machine: Machine; defaultDays: number; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [days, setDays] = useState(DAYS.includes(defaultDays as (typeof DAYS)[number]) ? defaultDays : 365);
  return (
    <Modal title={t("appSecrets.machine.renewTitle", { name: machine.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => updateMachine(env, machine, { days })).then((ok) => ok && onClose());
        }}
      >
        <ErrorBox error={error} />
        <p className="small">{t("appSecrets.machine.renewIntro")}</p>
        <label className="field">
          <span>{t("appSecrets.machine.validFromNow")}</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {t("appSecrets.machine.days", { count: d })}
              </option>
            ))}
          </select>
        </label>
        <Buttons busy={busy} submit={t("appSecrets.machine.renew")} onClose={onClose} />
      </form>
    </Modal>
  );
}

/** The secrets a machine could read: after revoking, those are the ones to replace at their source. */
export function ToReplace({ env, machine }: { env: OpenEnv; machine: Machine }) {
  const t = useT();
  const secrets = readable(machine, env.secrets);
  if (!secrets.length) return <p className="small">{t("appSecrets.revoke.nothing")}</p>;
  return (
    <>
      <p className="small">
        {machine.last_read_at ? t("appSecrets.revoke.replaceThese", { count: secrets.length }) : t("appSecrets.revoke.neverRead", { count: secrets.length })}
      </p>
      <ul className="small mono">
        {secrets.map((s) => (
          <li key={s.id}>{s.name}</li>
        ))}
      </ul>
    </>
  );
}

export function RevokeDialog({ env, machine, onClose }: { env: OpenEnv; machine: Machine; onClose: () => void }) {
  const t = useT();
  const { run, busy, error } = useRun();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Modal title={t("appSecrets.revoke.doneTitle", { name: machine.name })} open onClose={onClose}>
        <p className="info-box small">{t("appSecrets.revoke.done")}</p>
        <ToReplace env={env} machine={machine} />
        <button className="btn btn-primary" onClick={onClose}>
          {t("common.close")}
        </button>
      </Modal>
    );
  return (
    <Modal title={t("appSecrets.revoke.title", { name: machine.name })} open onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => revokeMachine(machine.id)).then((ok) => ok && setDone(true));
        }}
      >
        <ErrorBox error={error} />
        <p className="small">{t("appSecrets.revoke.intro")}</p>
        <p className="warn-box small">{t("appSecrets.revoke.copy")}</p>
        <Buttons busy={busy} submit={t("appSecrets.revoke.submit")} onClose={onClose} danger />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------- the command

/** Download vaultx-secrets with its sha256, and what to type on the machine. */
export function CliCard() {
  const t = useT();
  const release = useRelease(CLI_DIR);
  return (
    <Card title={t("appSecrets.cli.title")}>
      <p className="small">
        {t("appSecrets.cli.introBefore")} <strong>vaultx-secrets</strong> {t("appSecrets.cli.introAfter")}
      </p>
      <p className="row">
        <span>{t("appSecrets.cli.download")}</span>
        <a className="btn" href={`${CLI_DIR}/${CLI_FILE}`} download={CLI_FILE}>
          {CLI_FILE}
        </a>
        {release.data && <span className="muted small">{t("common.download.version", { version: release.data.version })}</span>}
      </p>
      <Checksums entries={releaseFiles(release.data, [CLI_FILE])} />
      <pre className="command small mono">{commands(window.location.origin, "vxm_…")}</pre>
      <ol className="steps small">
        <li>{t("appSecrets.cli.run")}</li>
        <li>{t("appSecrets.cli.env")}</li>
        <li>{t("appSecrets.cli.offline")}</li>
      </ol>
      <p className="muted small">
        {t("appSecrets.cli.helpBefore")} <code>node {CLI_FILE} --help</code>
      </p>
    </Card>
  );
}
