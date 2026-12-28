// Webkluis: de browser logt in op de Bitwarden-compatibele API van VaultX zoals de officiële
// webkluis van Bitwarden dat doet (/identity/connect/token met de afgeleide login-hash). De
// tokens en de user key leven enkel in het geheugen van dit tabblad; herladen, vergrendelen of
// 15 minuten niets doen gooit ze weg. Zo gelden de grens op mislukte pogingen, de
// tweestapsverificatie van de kluis, de apparatenlijst en de auditlog ook voor de webkluis.

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, reach, statusMessage } from "../api/client";
import type { VaultStatus } from "../api/types";
import type { UnlockParams, UserKey } from "./crypto";
import { t } from "../i18n";
import { forgetOrgKeys } from "./orgKeys";
import { lockLabel, lockMinutes } from "./lockTimeout";

export class VaultApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** De server vraagt een tweede stap (tweestapsverificatie van de kluis). `securityKey` bevat de
 * opties voor een beveiligingssleutel als de kluis er een heeft (Bitwarden-provider 7). */
export class TwoFactorRequired extends Error {
  constructor(
    public authenticator: boolean,
    public securityKey: Record<string, unknown> | null,
  ) {
    super(t("vault.session.secondStep"));
  }
}

export interface TwoFactorAnswer {
  /** Code uit de authenticator-app of de herstelcode. */
  code?: string;
  /** Antwoord van navigator.credentials.get. */
  securityKey?: Record<string, unknown>;
  remember: boolean;
}

interface Session {
  key: UserKey;
  email: string;
  /** De deviceIdentifier waarmee deze webkluis aanmeldde (de server kent hem zo). */
  deviceId: string;
  params: UnlockParams;
  encUserKey: string;
  access: string;
  refresh: string | null;
}

interface WebVaultState {
  key: UserKey | null;
  email: string | null;
  /** deviceIdentifier van deze webkluis bij de server (null als vergrendeld). */
  deviceId: string | null;
  /** The user key as the server keeps it (encrypted with the master key), to check it is the current one. */
  encUserKey: string | null;
  unlock: (status: VaultStatus, masterPassword: string, twoFactor?: TwoFactorAnswer) => Promise<void>;
  /** Ontgrendelen met een passkey (plugin kluis-passkey, backlog 264): geen master password, geen tweede stap. */
  unlockWithPasskey: (status: VaultStatus) => Promise<void>;
  lock: (reason?: string) => void;
  /** Waarom de kluis vanzelf vergrendeld werd (verlopen sessie, apparaat afgemeld …). */
  lockReason: string | null;
  /** Controleert het master password lokaal (voor items met "master password opnieuw vragen"). */
  verifyMasterPassword: (masterPassword: string) => Promise<boolean>;
  /** Noodtoegang: de user key versleutelen voor een publieke sleutel (vraagt het master password). */
  wrapUserKey: (masterPassword: string, publicKeyB64: string) => Promise<string>;
  /** Het bewijs van het master password voor de server (zoals bij ontgrendelen). */
  loginHash: (masterPassword: string) => Promise<string>;
  request: <T>(method: string, path: string, body?: unknown) => Promise<T>;
  /** Ruwe request met het access token (bijlagen). */
  fetchRaw: (path: string, init?: RequestInit) => Promise<Response>;
  /** Telt als activiteit: een lange export of import vergrendelt de kluis niet halverwege. */
  touch: () => void;
}

const WebVaultContext = createContext<WebVaultState | null>(null);

// The key derivation loads when a vault is unlocked, not with every page: it is not in the first download.
// The pages with an unlock form have it already (they use the same module for their items).
const vaultCrypto = () => import("./crypto");

const DEVICE_ID_KEY = "vaultx.webVault.deviceId";
const REMEMBER_KEY = "vaultx.webVault.twoFactor.";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Vaste identificatie van deze browser, zodat hij één regel in de apparatenlijst krijgt. */
function deviceIdentifier(): string {
  const s = storage();
  try {
    const existing = s?.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    s?.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** Bitwarden DeviceType voor deze browser (VaultX toont er een leesbare naam bij). */
export function browserDevice(ua = navigator.userAgent): { type: number; name: string } {
  if (/Edg\//.test(ua)) return { type: 12, name: "Edge" };
  if (/OPR\//.test(ua)) return { type: 11, name: "Opera" };
  if (/Vivaldi\//.test(ua)) return { type: 18, name: "Vivaldi" };
  if (/Firefox\//.test(ua)) return { type: 10, name: "Firefox" };
  if (/Chrome\//.test(ua)) return { type: 9, name: "Chrome" };
  if (/Safari\//.test(ua)) return { type: 17, name: "Safari" };
  return { type: 14, name: "browser" };
}

/** Het apparaat dat de webkluis zelf aanmaakt: "Vault-X-webkluis (Chrome)", in het Engels "Vault-X web vault (Chrome)".
    Before 0.9.8 the name had no hyphen. */
export function isWebVaultDevice(name: string): boolean {
  return /^Vault-?X(-webkluis| web vault)/.test(name);
}

function rememberedToken(email: string): string | null {
  try {
    return storage()?.getItem(REMEMBER_KEY + email) ?? null;
  } catch {
    return null;
  }
}

function setRememberedToken(email: string, token: string | null) {
  try {
    if (token) storage()?.setItem(REMEMBER_KEY + email, token);
    else storage()?.removeItem(REMEMBER_KEY + email);
  } catch {
    /* geen opslag: de code wordt dan elke keer gevraagd */
  }
}

function paramsOf(status: VaultStatus): UnlockParams & { email: string } {
  if (!status.email || !status.kdf_salt || status.kdf === null || !status.kdf_iterations)
    throw new Error(t("vault.session.notEnrolled"));
  return {
    email: status.email,
    salt: status.kdf_salt,
    kdf: status.kdf,
    iterations: status.kdf_iterations,
    memory: status.kdf_memory,
    parallelism: status.kdf_parallelism,
  };
}

function errorMessage(data: Record<string, unknown>, fallback: string): string {
  const model = (data.ErrorModel ?? data.errorModel) as { Message?: string } | undefined;
  if (typeof model?.Message === "string") return model.Message;
  if (typeof data.message === "string") return data.message;
  if (typeof data.error_description === "string") return data.error_description;
  return fallback;
}


async function tokenRequest(form: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch("/identity/connect/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(form).toString(),
      credentials: "omit",
      // Een omleiding (bv. Authentik forward-auth in NPM) is hier altijd fout: niet volgen.
      redirect: "manual",
    });
  } catch {
    throw new VaultApiError(0, t("vault.session.unreachable"));
  }
  if (res.type === "opaqueredirect") throw new VaultApiError(0, t("vault.session.unreachable"));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return data;
  const providers = (data.TwoFactorProviders2 ?? data.twoFactorProviders2) as Record<string, unknown> | undefined;
  if (providers)
    throw new TwoFactorRequired("0" in providers, (providers["7"] as Record<string, unknown> | null) ?? null);
  throw new VaultApiError(res.status, errorMessage(data, statusMessage(res.status)));
}

/** Does this answer of /identity/connect/token end the session? Not when the server was not reached, is
    busy or is being updated: then the tokens are still good. */
export function sessionEnded(err: unknown): boolean {
  return err instanceof TwoFactorRequired || (err instanceof VaultApiError && [400, 401, 403].includes(err.status));
}

export function WebVaultProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [lockReason, setLockReason] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const lastActivity = useRef(Date.now());
  const touch = useCallback(() => {
    lastActivity.current = Date.now();
  }, []);
  sessionRef.current = session;
  // Counts the locks: an unlock that was still under way when the vault was locked must not open it again.
  const locks = useRef(0);
  // Requests that find out at the same time that the access token expired share one refresh.
  const refreshing = useRef<Promise<string | null> | null>(null);

  const lock = useCallback((reason?: string) => {
    locks.current += 1;
    refreshing.current = null;
    sessionRef.current = null;
    setSession(null);
    setLockReason(reason ?? null);
    forgetOrgKeys();
    // Ontsleutelde items niet in de cache laten staan.
    qc.removeQueries({ queryKey: ["webvault"] });
  }, [qc]);

  const unlock = useCallback(async (status: VaultStatus, masterPassword: string, twoFactor?: TwoFactorAnswer) => {
    const { email, ...params } = paramsOf(status);
    const locksBefore = locks.current;
    const { deriveLogin, openUserKey } = await vaultCrypto();
    const { masterKey, loginHash } = await deriveLogin(params, masterPassword);
    try {
      const device = browserDevice();
      const deviceId = deviceIdentifier();
      const form: Record<string, string> = {
        grant_type: "password",
        username: email,
        password: loginHash,
        scope: "api offline_access",
        client_id: "web",
        deviceType: String(device.type),
        deviceIdentifier: deviceId,
        deviceName: t("vault.session.deviceName", { browser: device.name }),
      };
      const remembered = rememberedToken(email);
      if (twoFactor?.securityKey) {
        Object.assign(form, {
          twoFactorToken: JSON.stringify(twoFactor.securityKey),
          twoFactorProvider: "7",
          twoFactorRemember: twoFactor.remember ? "1" : "0",
        });
      } else if (twoFactor?.code) {
        const code = twoFactor.code.replace(/\s+/g, "");
        Object.assign(form, {
          twoFactorToken: code,
          // Zes cijfers: authenticator-app; iets langers: de herstelcode.
          twoFactorProvider: /^\d{6,8}$/.test(code) ? "0" : "8",
          twoFactorRemember: twoFactor.remember ? "1" : "0",
        });
      } else if (remembered) {
        Object.assign(form, { twoFactorToken: remembered, twoFactorProvider: "5", twoFactorRemember: "0" });
      }
      let data: Record<string, unknown>;
      try {
        data = await tokenRequest(form);
      } catch (err) {
        if (err instanceof TwoFactorRequired && remembered && !twoFactor) setRememberedToken(email, null);
        throw err;
      }
      if (typeof data.TwoFactorToken === "string") setRememberedToken(email, data.TwoFactorToken);
      const encUserKey = String(data.Key ?? data.key ?? "");
      const key = await openUserKey(masterKey, encUserKey);
      if (locks.current !== locksBefore) throw new Error(t("vault.session.locked"));
      lastActivity.current = Date.now();
      setLockReason(null);
      setSession({
        key,
        email,
        deviceId,
        params,
        encUserKey,
        access: String(data.access_token),
        refresh: typeof data.refresh_token === "string" ? data.refresh_token : null,
      });
    } finally {
      masterKey.fill(0);
    }
  }, []);

  const unlockWithPasskey = useCallback(async (status: VaultStatus) => {
    const { email, ...params } = paramsOf(status);
    // Pas laden als iemand het gebruikt: houdt de eerste download klein.
    const [{ askUnlockPasskey }, { openUserKeyWithPrf }] = await Promise.all([import("./passkeyUnlock"), vaultCrypto()]);
    const locksBefore = locks.current;
    const { assertion, prf } = await askUnlockPasskey();
    try {
      const device = browserDevice();
      const deviceId = deviceIdentifier();
      const data = await tokenRequest({
        grant_type: "webauthn",
        username: email,
        deviceResponse: JSON.stringify(assertion),
        scope: "api offline_access",
        client_id: "web",
        deviceType: String(device.type),
        deviceIdentifier: deviceId,
        deviceName: t("vault.session.deviceName", { browser: device.name }),
      });
      const key = await openUserKeyWithPrf(String(data.VaultxPasskeyKey ?? ""), prf);
      if (locks.current !== locksBefore) throw new Error(t("vault.session.locked"));
      lastActivity.current = Date.now();
      setLockReason(null);
      setSession({
        key,
        email,
        deviceId,
        params,
        // De gewone user key (met de master key) voor "master password opnieuw vragen" en noodtoegang.
        encUserKey: String(data.Key ?? data.key ?? ""),
        access: String(data.access_token),
        refresh: typeof data.refresh_token === "string" ? data.refresh_token : null,
      });
    } finally {
      prf.fill(0);
    }
  }, []);

  const verifyMasterPassword = useCallback(async (masterPassword: string) => {
    const s = sessionRef.current;
    if (!s) return false;
    const { deriveLogin, openUserKey } = await vaultCrypto();
    const { masterKey } = await deriveLogin(s.params, masterPassword);
    try {
      await openUserKey(masterKey, s.encUserKey);
      return true;
    } catch {
      return false;
    } finally {
      masterKey.fill(0);
    }
  }, []);

  const wrapUserKey = useCallback(async (masterPassword: string, publicKeyB64: string) => {
    const s = sessionRef.current;
    if (!s) throw new Error(t("vault.session.locked"));
    const { wrapUserKeyFor } = await vaultCrypto();
    return wrapUserKeyFor(s.params, masterPassword, s.encUserKey, publicKeyB64);
  }, []);

  const loginHash = useCallback(async (masterPassword: string) => {
    const s = sessionRef.current;
    if (!s) throw new Error(t("vault.session.locked"));
    const { deriveLogin } = await vaultCrypto();
    return (await deriveLogin(s.params, masterPassword)).loginHash;
  }, []);

  /** A new access token; null when the session is over. Throws when the server could not be asked. */
  const refreshAccess = useCallback((): Promise<string | null> => {
    const s = sessionRef.current;
    if (!s?.refresh) return Promise.resolve(null);
    if (refreshing.current) return refreshing.current;
    const locksBefore = locks.current;
    const run = (async () => {
      try {
        const data = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refresh!, client_id: "web" });
        const now = sessionRef.current;
        if (locks.current !== locksBefore || !now) throw new VaultApiError(401, t("vault.session.locked"));
        const next = { ...now, access: String(data.access_token) };
        sessionRef.current = next;
        setSession(next);
        return next.access;
      } catch (err) {
        if (locks.current === locksBefore && sessionEnded(err)) return null;
        throw err;
      }
    })();
    refreshing.current = run;
    const done = () => {
      if (refreshing.current === run) refreshing.current = null;
    };
    run.then(done, done);
    return run;
  }, []);

  const fetchRaw = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const s = sessionRef.current;
      if (!s) throw new VaultApiError(401, t("vault.session.locked"));
      const locksBefore = locks.current;
      const send = async (token: string) => {
        try {
          return await reach(path, {
            ...init,
            credentials: "omit",
            headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
          });
        } catch (err) {
          throw err instanceof ApiError ? new VaultApiError(err.status, err.message) : err;
        }
      };
      let res = await send(s.access);
      if (res.status === 401) {
        const token = await refreshAccess();
        if (!token) {
          // Locked (and perhaps unlocked again) meanwhile: this answer is about the previous session.
          if (locks.current === locksBefore) lock(t("vault.session.expired"));
          throw new VaultApiError(401, t("vault.session.locked"));
        }
        res = await send(token);
      }
      return res;
    },
    [lock, refreshAccess],
  );

  const request = useCallback(
    async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetchRaw(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        // The error page of a proxy, not an answer of Vault-X.
        throw new VaultApiError(res.ok ? 502 : res.status, statusMessage(res.ok ? 502 : res.status));
      }
      if (!res.ok)
        throw new VaultApiError(res.status, errorMessage((data ?? {}) as Record<string, unknown>, statusMessage(res.status)));
      return data as T;
    },
    [fetchRaw],
  );

  useEffect(() => {
    if (!session) return;
    const events = ["keydown", "pointerdown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const check = () => {
      const minutes = lockMinutes();
      if (Date.now() - lastActivity.current > minutes * 60_000)
        lock(t("vault.session.idle", { time: lockLabel(t, minutes) }));
    };
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [session, lock, touch]);

  return (
    <WebVaultContext.Provider
      value={{
        key: session?.key ?? null,
        email: session?.email ?? null,
        deviceId: session?.deviceId ?? null,
        encUserKey: session?.encUserKey ?? null,
        unlock,
        unlockWithPasskey,
        lock,
        lockReason,
        verifyMasterPassword,
        wrapUserKey,
        loginHash,
        request,
        fetchRaw,
        touch,
      }}
    >
      {children}
    </WebVaultContext.Provider>
  );
}

export function useWebVault(): WebVaultState {
  const ctx = useContext(WebVaultContext);
  if (!ctx) throw new Error("WebVaultProvider is missing");
  return ctx;
}
