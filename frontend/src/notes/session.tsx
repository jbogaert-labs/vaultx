// Ontgrendelde kluis in de browser. De user key leeft enkel in het geheugen van dit tabblad,
// als niet-exporteerbare WebCrypto-sleutel; herladen, vergrendelen of een tijd niets doen
// (standaard 15 minuten, per browser te kiezen: vault/lockTimeout.ts) gooit hem weg.
// One unlock per tab: the vault, Notes and the Configs vault share it. With the web vault open, Notes and
// Configs use its key; unlocking Notes or Configs also opens the web vault in the background (when the vault
// asks no second step), and locking one locks the other.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, setKeyGeneration } from "../api/client";
import { t } from "../i18n";
import type { VaultStatus } from "../api/types";
import type { UserKey } from "../vault/crypto";
import { lockMinutes } from "../vault/lockTimeout";
import { useWebVault } from "../vault/webSession";

interface VaultKeyState {
  key: UserKey | null;
  unlock: (status: VaultStatus, masterPassword: string) => Promise<void>;
  /** Ontgrendelen met een passkey (plugin kluis-passkey, backlog 264). */
  unlockWithPasskey: () => Promise<void>;
  lock: () => void;
}

const VaultKeyContext = createContext<VaultKeyState | null>(null);

// The key derivation loads when someone unlocks, not with every page (see vault/webSession.tsx).
const vaultCrypto = () => import("../vault/crypto");

export function VaultKeyProvider({ children }: { children: ReactNode }) {
  const [own, setKey] = useState<UserKey | null>(null);
  const lastActivity = useRef(Date.now());
  const webVault = useWebVault();
  // The web vault's key, once checked to be the current one (its generation then goes along with writes).
  const [adopted, setAdopted] = useState<UserKey | null>(null);
  const key = own ?? (adopted && adopted === webVault.key ? adopted : null);
  useEffect(() => {
    const web = webVault.key;
    const enc = webVault.encUserKey;
    if (own || !web || !enc || adopted === web) return;
    let alive = true;
    void Promise.all([api.get<VaultStatus>("/api/v1/me/vault"), fingerprint(enc)])
      .then(([status, mine]) => {
        if (!alive || status.key_fingerprint !== mine || status.key_generation == null) return;
        setKeyGeneration(status.key_generation);
        setAdopted(web);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [own, adopted, webVault.key, webVault.encUserKey]);

  // Vergrendelen vergeet ook de sleutelgeneratie: zonder sleutel schrijft dit tabblad niets weg.
  const forget = useCallback(() => {
    setKey(null);
    setAdopted(null);
    setKeyGeneration(null);
  }, []);
  const webLock = webVault.lock;
  const lock = useCallback(() => {
    forget();
    webLock();
  }, [forget, webLock]);
  // The web vault locked (timer, Lock button, signed out elsewhere): Notes and Configs lock with it.
  const webOpen = useRef(false);
  useEffect(() => {
    if (webOpen.current && !webVault.key) forget();
    webOpen.current = !!webVault.key;
  }, [webVault.key, forget]);
  const webRef = useRef(webVault);
  webRef.current = webVault;

  const unlock = useCallback(async (status: VaultStatus, masterPassword: string) => {
    if (!status.kdf_salt || status.kdf === null || !status.kdf_iterations) throw new Error(t("vault.session.notEnrolled"));
    const { deriveLogin, openUserKey } = await vaultCrypto();
    const { masterKey, loginHash } = await deriveLogin(
      {
        salt: status.kdf_salt,
        kdf: status.kdf,
        iterations: status.kdf_iterations,
        memory: status.kdf_memory,
        parallelism: status.kdf_parallelism,
      },
      masterPassword,
    );
    try {
      const res = await api.post<{ user_key: string; key_generation?: number }>("/api/v1/me/vault/unlock", {
        master_password_hash: loginHash,
      });
      lastActivity.current = Date.now();
      const opened = await openUserKey(masterKey, res.user_key);
      setKeyGeneration(res.key_generation ?? null);
      setKey(opened);
    } finally {
      masterKey.fill(0);
    }
    // The same password opens the web vault too, in the background. A vault with a second step
    // (or any other refusal) simply stays locked until it is opened on My vault.
    if (!webRef.current.key) void webRef.current.unlock(status, masterPassword).catch(() => undefined);
  }, []);

  const unlockWithPasskey = useCallback(async () => {
    // Pas laden als iemand het gebruikt: houdt de eerste download klein.
    const [{ askUnlockPasskey, PASSKEY_UNLOCK_BASE }, { openUserKeyWithPrf }] = await Promise.all([
      import("../vault/passkeyUnlock"),
      vaultCrypto(),
    ]);
    const { assertion, prf } = await askUnlockPasskey();
    try {
      const res = await api.post<{ wrapped_user_key: string; key_generation?: number }>(
        `${PASSKEY_UNLOCK_BASE}/unlock`,
        { credential: assertion },
      );
      lastActivity.current = Date.now();
      const opened = await openUserKeyWithPrf(res.wrapped_user_key, prf);
      setKeyGeneration(res.key_generation ?? null);
      setKey(opened);
    } finally {
      prf.fill(0);
    }
  }, []);

  useEffect(() => {
    if (!own) return;
    const touch = () => (lastActivity.current = Date.now());
    const events = ["keydown", "pointerdown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const check = () => {
      // With the web vault open its own timer decides, for both (the effect above locks along).
      if (webRef.current.key) return;
      if (Date.now() - lastActivity.current > lockMinutes() * 60_000) forget();
    };
    // Browsers vertragen timers in achtergrondtabs: bij terugkeren naar de tab meteen controleren.
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [own, forget]);

  return <VaultKeyContext.Provider value={{ key, unlock, unlockWithPasskey, lock }}>{children}</VaultKeyContext.Provider>;
}

/** sha256 (hex) of the encrypted user key, as the server reports it in the vault status. */
async function fingerprint(encUserKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encUserKey));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function useVaultKey(): VaultKeyState {
  const ctx = useContext(VaultKeyContext);
  if (!ctx) throw new Error("VaultKeyProvider is missing");
  return ctx;
}
