// The existing second step of the password sign-in, to confirm removing or adding one (security review
// VX-05): a 6-digit code from the authenticator app, the recovery code, or (field left empty) a linked key.

import { api } from "../api/client";
import type { WebAuthnOptions } from "../api/types";
import { t } from "../i18n";
import { getAssertion, webAuthnSupported } from "../webauthn";

export async function secondStepProof(input: string): Promise<Record<string, unknown>> {
  const given = input.trim();
  if (/^\d{6}$/.test(given)) return { code: given };
  if (given) return { recovery_code: given };
  const { options } = await api.post<{ options: WebAuthnOptions | null }>("/api/v1/me/security-keys/challenge");
  if (!options || !webAuthnSupported()) throw new Error(t("users.keys.notHere"));
  return { security_key: await getAssertion(options) };
}
