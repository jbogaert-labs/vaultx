// Mijn account > Authentik-accounts: meerdere Authentik-identiteiten (bv. alex en akadmin) komen
// in hetzelfde VaultX-account. Koppelen gaat via een gewone Authentik-login met ?link=1, na een
// bevestiging met het VaultX-wachtwoord en de tweede stap.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client";
import type { LoginKeyStatus } from "../api/types";
import { formatDate, relative } from "../format";
import { useT } from "../i18n";
import { secondStepProof } from "./loginProof";
import { Badge, Card, Empty, ErrorBox } from "./ui";

interface Identities {
  primary: { issuer: string; username: string | null; email: string | null } | null;
  linked: {
    id: string;
    username: string | null;
    email: string | null;
    created_at: string;
    last_login_at: string | null;
  }[];
}

export function AuthentikIdentities({ justLinked }: { justLinked: string | null }) {
  const t = useT();
  const qc = useQueryClient();
  const methods = useQuery({
    queryKey: ["auth", "methods"],
    queryFn: () => api.get<{ authentik: boolean }>("/auth/methods"),
  });
  const authentik = !!methods.data?.authentik;
  const q = useQuery({ queryKey: ["me", "identities"], queryFn: () => api.get<Identities>("/api/v1/me/identities") });
  const unlink = useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/me/identities/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me", "identities"] }),
  });
  const keys = useQuery({
    queryKey: ["me", "security-keys"],
    queryFn: () => api.get<LoginKeyStatus>("/api/v1/me/security-keys"),
  });
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [proof, setProof] = useState("");
  const hasPassword = !!keys.data?.has_password;
  const hasSecondStep = !!keys.data && (!!keys.data.totp || keys.data.keys.length > 0);
  const here = window.location.pathname;
  const start = useMutation({
    mutationFn: async () =>
      api.post<{ url: string }>("/auth/link/start", {
        next: here,
        ...(hasPassword ? { password } : {}),
        ...(hasPassword && hasSecondStep ? await secondStepProof(proof) : {}),
      }),
    onSuccess: (res) => window.location.assign(res.url),
  });
  const data = q.data;
  return (
    <Card
      title={t("users.identities.title")}
      actions={
        authentik && (
          <button
            className="btn"
            disabled={start.isPending}
            onClick={() => (hasPassword ? setConfirming(true) : start.mutate())}
          >
            {t("users.identities.link")}
          </button>
        )
      }
    >
      <ErrorBox error={q.error ?? unlink.error ?? (confirming ? null : start.error)} />
      {confirming && (
        <form
          className="form"
          style={{ maxWidth: 520 }}
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          <p className="small">{t("users.identities.confirmIntro")}</p>
          <label className="field">
            <span>{t("users.totp.password")}</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {hasSecondStep && (
            <label className="field">
              <span>{t("users.keys.proof")}</span>
              <input autoComplete="one-time-code" value={proof} onChange={(e) => setProof(e.target.value)} />
            </label>
          )}
          <ErrorBox error={start.error} />
          <div className="form-actions">
            <button className="btn btn-primary" disabled={start.isPending || !password}>
              {t("users.identities.continue")}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setConfirming(false);
                setPassword("");
                setProof("");
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
      {methods.data && !authentik && (
        <div className="info-box small">{t("users.identities.onlyThere")}</div>
      )}
      {justLinked === "1" && <div className="info-box small">{t("users.identities.linked")}</div>}
      {justLinked === "eigen" && (
        <div className="warn-box small">
          {t("users.identities.own")}
        </div>
      )}
      <p className="muted small">
        {t("users.identities.intro")}
      </p>
      {data && !data.primary && !data.linked.length && <Empty>{t("users.identities.none")}</Empty>}
      {data && (data.primary || data.linked.length > 0) && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("users.identities.columns.account")}</th>
                <th>{t("users.identities.columns.linked")}</th>
                <th>{t("users.identities.columns.lastUsed")}</th>
                <th>
                  <span className="sr-only">{t("users.identities.columns.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.primary && (
                <tr>
                  <td>
                    {data.primary.username ?? data.primary.email} <Badge tone="info">{t("users.identities.ownBadge")}</Badge>
                  </td>
                  <td className="muted">—</td>
                  <td className="muted">—</td>
                  <td />
                </tr>
              )}
              {data.linked.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.username ?? i.email}
                    {i.email && i.username && <span className="muted small"> {i.email}</span>}
                  </td>
                  <td>{formatDate(i.created_at)}</td>
                  <td>{i.last_login_at ? relative(i.last_login_at) : t("format.never")}</td>
                  <td>
                    <button
                      className="btn btn-ghost small"
                      onClick={() => unlink.mutate(i.id)}
                      disabled={unlink.isPending}
                    >
                      {t("users.identities.unlink")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
