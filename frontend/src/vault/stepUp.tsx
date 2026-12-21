/**
 * Bewijs voor een gevoelige stap in de webkluis: het master password plus, als tweestapsverificatie
 * aan staat, de tweede stap (een code, de herstelcode of een gekoppelde sleutel). Gebruikt waar een
 * open sessie alleen niet mag volstaan, zoals noodtoegang goedkeuren of overnemen toestaan.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { VaultStatus, WebAuthnOptions } from "../api/types";
import { getAssertion, webAuthnSupported } from "../webauthn";
import { t, useT } from "../i18n";

const BASE = "/api/v1/me/vault";

export type SecondStep = { code?: string; security_key?: Record<string, unknown> };

/** De tweede stap als bewijs: de ingevulde code, of (leeg) een antwoord van een gekoppelde sleutel. */
export async function secondStepProof(s: VaultStatus, code: string): Promise<SecondStep> {
  if (!s.two_factor_enabled) return {};
  if (code.trim()) return { code: code.trim() };
  if (!s.security_keys.length || !webAuthnSupported()) throw new Error(t("myvault.useProof.needCode"));
  const { options } = await api.post<{ options: WebAuthnOptions | null }>(`${BASE}/2fa/challenge`);
  if (!options) throw new Error(t("myvault.useProof.keyNoDomain"));
  return { security_key: await getAssertion(options) };
}

export function useVaultStatus() {
  return useQuery({ queryKey: ["vault"], queryFn: () => api.get<VaultStatus>(BASE) });
}

/** Veld voor de tweede stap; niets als tweestapsverificatie uit staat. */
export function SecondStepInput({
  s,
  value,
  onChange,
}: {
  s: VaultStatus | undefined;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useT();
  if (!s?.two_factor_enabled) return null;
  return (
    <label>
      {t("myvault.authenticator.codeOrRecovery")}
      {s.security_keys.length ? t("myvault.authenticator.orKey") : ""}
      <input autoComplete="one-time-code" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
