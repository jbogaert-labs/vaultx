// NPM beheren > Certificaten > Niet in gebruik (backlog 285): de certificaten die geen enkele host of
// stream gebruikt, de vervallen eerst, en ze in één keer verwijderen. Zoals op het tabblad Beveiliging
// gaat elk certificaat door hetzelfde voorbeeld en dezelfde controle als een gewone verwijdering
// (services/npm_manage.py): hangt er intussen een host aan, dan weigert de server en blijft het staan.
import { useMemo, useState } from "react";
import { api } from "../api/client";
import { ChangeStatusBadge } from "../components/npmProtection";
import { Badge, Empty } from "../components/ui";
import { t } from "../i18n";
import type { ManageChange, Plan } from "./NpmManage";
import {
  type CertRow,
  daysLeft,
  deleteBody,
  initialChoice,
  isExpired,
  keepChoice,
  npmTime,
  toggle,
  toggleAll,
  unusedCertificates,
} from "./npmCertificatesModel";

type CertState = { plan?: Plan; result?: ManageChange; error?: string };
type Phase = "choose" | "preview" | "done";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** De vervaldatum van een certificaat (UTC, zoals NPM ze geeft) met hoe lang nog. */
export function Expiry({ value }: { value?: unknown }) {
  const at = npmTime(value);
  if (at === null) return <span className="muted">—</span>;
  const now = Date.now();
  const days = daysLeft(value, now) ?? 0;
  const expired = isExpired(value, now);
  return (
    <>
      {new Date(at).toISOString().slice(0, 10)}{" "}
      <Badge tone={expired ? "bad" : days < 21 ? "warn" : "good"}>
        {expired ? t("npmUi.npmManage.expired") : t("npmUi.npmManage.daysDaysLeft", { days })}
      </Badge>
    </>
  );
}

/** Alle certificaten, of enkel die zonder host. */
export function CertificateFilter({
  total,
  unused,
  unusedOnly,
  onChange,
}: {
  total: number;
  unused: number;
  unusedOnly: boolean;
  onChange: (unusedOnly: boolean) => void;
}) {
  return (
    <div className="seg cert-filter" role="group" aria-label={t("npmUi.npmCertificates.show")}>
      <button type="button" className={unusedOnly ? undefined : "active"} aria-pressed={!unusedOnly} onClick={() => onChange(false)}>
        {t("npmUi.npmCertificates.all", { count: total })}
      </button>
      <button type="button" className={unusedOnly ? "active" : undefined} aria-pressed={unusedOnly} onClick={() => onChange(true)}>
        {t("npmUi.npmCertificates.unused", { count: unused })}
      </button>
    </div>
  );
}

export function UnusedCertificates({
  rows,
  mbase,
  write,
  onDone,
}: {
  rows: CertRow[];
  mbase: string;
  write: boolean;
  onDone: () => void;
}) {
  const [now] = useState(() => Date.now());
  const live = useMemo(() => unusedCertificates(rows, now), [rows, now]);
  // Een momentopname: na het verwijderen ververst de pagina het overzicht, maar de resultaten blijven
  // staan tot je op "Opnieuw bekijken" klikt.
  const [list, setList] = useState(live);
  const [choice, setChoice] = useState<number[]>(() => initialChoice(live));
  const [phase, setPhase] = useState<Phase>("choose");
  const [states, setStates] = useState<Record<number, CertState>>({});
  const [busy, setBusy] = useState(false);
  // Tijdens het kiezen volgt de lijst het overzicht (Vernieuwen, of een wijziging elders); je vinkjes blijven.
  if (phase === "choose" && !busy && list !== live) {
    setChoice(keepChoice(list, choice, live));
    setList(live);
  }
  const chosen = list.filter((c) => choice.includes(c.id));
  const ready = chosen.filter((c) => states[c.id]?.plan?.can_apply);
  const put = (id: number, st: CertState) => setStates((all) => ({ ...all, [id]: st }));
  const removed = list.filter((c) => states[c.id]?.result?.status === "applied").length;

  function restart() {
    setList(live);
    setChoice(initialChoice(live));
    setStates({});
    setPhase("choose");
  }

  async function previewAll() {
    setBusy(true);
    setStates({});
    for (const c of chosen) {
      try {
        put(c.id, { plan: await api.post<Plan>(`${mbase}/certificate/preview`, deleteBody(c.id)) });
      } catch (e) {
        put(c.id, { error: errorText(e) });
      }
    }
    setPhase("preview");
    setBusy(false);
  }

  async function removeAll() {
    setBusy(true);
    for (const c of ready) {
      const plan = states[c.id]?.plan as Plan;
      try {
        const result = await api.post<ManageChange>(`${mbase}/certificate/apply`, {
          ...deleteBody(c.id),
          expected_modified_on: plan.modified_on,
          verify: false,
        });
        put(c.id, { plan, result });
      } catch (e) {
        put(c.id, { plan, error: errorText(e) });
      }
    }
    setPhase("done");
    setBusy(false);
    onDone();
  }

  if (list.length === 0) return <Empty>{t("npmUi.npmCertificates.none")}</Empty>;
  const locked = !write || phase !== "choose" || busy;
  return (
    <>
      <p className="small">{t("npmUi.npmCertificates.intro")}</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {write && (
                <th>
                  <input
                    type="checkbox"
                    checked={list.every((c) => choice.includes(c.id))}
                    disabled={locked}
                    onChange={() => setChoice(toggleAll(list, choice))}
                    aria-label={t("npmUi.npmCertificates.tickAll")}
                  />
                </th>
              )}
              <th>{t("npmUi.npmManage.name")}</th>
              <th>{t("npmUi.npmManage.domains")}</th>
              <th>{t("npmUi.npmManage.kind")}</th>
              <th>{t("npmUi.npmManage.expires")}</th>
              {write && <th>{t("npmUi.npmHardening.result")}</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id}>
                {write && (
                  <td>
                    <input
                      type="checkbox"
                      checked={choice.includes(c.id)}
                      disabled={locked}
                      onChange={() => setChoice(toggle(choice, c.id))}
                      aria-label={t("npmUi.npmCertificates.tick", { label: c.label })}
                    />
                  </td>
                )}
                <td>
                  <strong>{c.label}</strong>
                </td>
                <td>
                  <div className="stack">
                    {c.domains.map((d) => (
                      <span key={d} className="mono small">
                        {d}
                      </span>
                    ))}
                  </div>
                </td>
                <td>{c.letsEncrypt ? "Let's Encrypt" : t("npmUi.npmManage.ownCertificate")}</td>
                <td className="small">
                  <Expiry value={c.expiresOn} />
                </td>
                {write && (
                  <td>
                    <CertOutcome st={states[c.id]} chosen={choice.includes(c.id)} phase={phase} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {phase === "done" && (
        <p className="small" role="status">
          {t("npmUi.npmCertificates.summary", { removed, failed: chosen.length - removed })}
        </p>
      )}
      {write && (
        <div className="form-actions row cert-actions">
          {phase === "choose" && (
            <button className="btn btn-primary" disabled={busy || chosen.length === 0} onClick={() => void previewAll()}>
              {busy ? t("npmUi.npmHardening.creatingPreview") : t("npmUi.npmCertificates.previewFor", { count: chosen.length })}
            </button>
          )}
          {phase === "preview" && (
            <>
              <button className="btn" disabled={busy} onClick={() => setPhase("choose")}>
                {t("npmUi.npmHardening.back")}
              </button>
              <button className="btn btn-danger" disabled={busy || ready.length === 0} onClick={() => void removeAll()}>
                {busy ? t("npmUi.npmHardening.working") : t("npmUi.npmCertificates.remove", { count: ready.length })}
              </button>
            </>
          )}
          {phase === "done" && (
            <button className="btn" onClick={restart}>
              {t("npmUi.npmHardening.reviewAgain")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function CertOutcome({ st, chosen, phase }: { st?: CertState; chosen: boolean; phase: Phase }) {
  if (st?.result)
    return (
      <>
        <ChangeStatusBadge status={st.result.status} />
        {st.result.message && <div className="small muted">{st.result.message}</div>}
      </>
    );
  if (st?.error) return <span className="small error-text">{st.error}</span>;
  const plan = st?.plan;
  if (!plan) return <span className="muted small">{phase !== "choose" && !chosen ? t("npmUi.npmCertificates.stays") : ""}</span>;
  const blocks = plan.checks.filter((k) => k.level === "block");
  const warns = plan.checks.filter((k) => k.level === "warn");
  return (
    <div className="small">
      {blocks.length > 0 ? (
        <Badge tone="bad">{t("npmUi.npmHardening.canT")}</Badge>
      ) : (
        <Badge tone="good">{t("npmUi.npmCertificates.ready")}</Badge>
      )}
      {[...blocks, ...warns].map((k) => (
        <div key={k.code} className={k.level === "block" ? "error-text" : "muted"}>
          {k.message}
        </div>
      ))}
    </div>
  );
}
