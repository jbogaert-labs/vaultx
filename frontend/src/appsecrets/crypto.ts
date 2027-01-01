// App secrets (plugin app-geheimen): the keys and formats, shared by the web interface (the owner) and the
// vaultx-secrets command (a machine). docs/app-geheimen.md explains the design and the threat model;
// backend/tests/test_app_secrets.py implements the same in Python and checks the same test vectors.
//
// Only WebCrypto, which browsers and Node 20+ both have: AES-256-GCM with a random nonce of 12 bytes, and
// HKDF-SHA256 to derive keys. Every ciphertext is authenticated together with its place (the ids of the
// secret, the version and the machine), so the server cannot move one to another place unnoticed.
//
// No texts here: an error carries a code and whoever shows it translates.

export type Bytes = Uint8Array<ArrayBuffer>;

const INFO = "vaultx/app-secrets/v1/";
const FORMAT = "v1";
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

export const TOKEN_PREFIX = "vxm_";
export const LOGIN_PREFIX = "vxma_";
/** A name of a secret is the name of an environment variable. */
export const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
/** The largest value, in bytes of UTF-8. */
export const MAX_VALUE_BYTES = 64 * 1024;

export type CryptoErrorCode = "format" | "damaged" | "token";

/** Something could not be opened: another format, the wrong key or a ciphertext in the wrong place. */
export class SecretsCryptoError extends Error {
  constructor(public code: CryptoErrorCode) {
    super(code);
    this.name = "SecretsCryptoError";
  }
}

const subtle = () => globalThis.crypto.subtle;

export function randomBytes(n: number): Bytes {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function unb64u(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new SecretsCryptoError("format");
  const bin = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function uuidBytes(id: string): Bytes {
  if (!UUID.test(id)) throw new SecretsCryptoError("format");
  const h = id.replaceAll("-", "");
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = Number.parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function uuidFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new SecretsCryptoError("format");
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** HKDF-SHA256 without salt, 32 bytes. */
export async function hkdf(key: Bytes, info: string): Promise<Bytes> {
  const base = await subtle().importKey("raw", key, "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: enc.encode(INFO + info) },
    base,
    256,
  );
  return new Uint8Array(bits);
}

async function aes(key: Bytes, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  if (key.length !== 32) throw new SecretsCryptoError("format");
  return subtle().importKey("raw", key, "AES-GCM", false, [usage]);
}

/** "v1.<nonce>.<ciphertext and tag>", authenticated together with `aad`. */
export async function seal(key: Bytes, plain: Bytes, aad: string): Promise<string> {
  const nonce = randomBytes(12);
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: nonce, additionalData: enc.encode(aad) }, await aes(key, "encrypt"), plain);
  return `${FORMAT}.${b64u(nonce)}.${b64u(new Uint8Array(ct))}`;
}

export async function unseal(key: Bytes, sealed: string, aad: string): Promise<Bytes> {
  const parts = typeof sealed === "string" ? sealed.split(".") : [];
  if (parts.length !== 3 || parts[0] !== FORMAT) throw new SecretsCryptoError("format");
  const nonce = unb64u(parts[1]);
  const ct = unb64u(parts[2]);
  if (nonce.length !== 12 || ct.length < 16) throw new SecretsCryptoError("format");
  const k = await aes(key, "decrypt");
  try {
    return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: nonce, additionalData: enc.encode(aad) }, k, ct));
  } catch {
    throw new SecretsCryptoError("damaged");
  }
}

// ------------------------------------------------------------------------------------ an environment

/** The two keys derived from an environment key: one to seal, one for the index of names. */
export interface EnvKeys {
  enc: Bytes;
  index: Bytes;
}

export async function envKeys(envKey: Bytes): Promise<EnvKeys> {
  if (envKey.length !== 32) throw new SecretsCryptoError("format");
  return { enc: await hkdf(envKey, "env/enc"), index: await hkdf(envKey, "env/index") };
}

/** HMAC of the name: lets the server refuse the same name twice without knowing it. */
export async function nameHash(keys: EnvKeys, name: string): Promise<string> {
  const k = await subtle().importKey("raw", keys.index, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await subtle().sign("HMAC", k, enc.encode(name))));
}

export const sealName = (keys: EnvKeys, secretId: string, name: string) => seal(keys.enc, enc.encode(name), `name:${secretId}`);

export async function openName(keys: EnvKeys, secretId: string, sealed: string): Promise<string> {
  return text(await unseal(keys.enc, sealed, `name:${secretId}`));
}

export const sealValueKey = (keys: EnvKeys, secretId: string, versionId: string, valueKey: Bytes) =>
  seal(keys.enc, valueKey, `vk:${secretId}:${versionId}`);

export const openValueKey = (keys: EnvKeys, secretId: string, versionId: string, sealed: string) =>
  unseal(keys.enc, sealed, `vk:${secretId}:${versionId}`);

export interface SecretDoc {
  name: string;
  value: string;
}

function text(bytes: Bytes): string {
  try {
    return dec.decode(bytes);
  } catch {
    throw new SecretsCryptoError("damaged");
  }
}

/** Name and value together, sealed with the value key of this version. */
export const sealValue = (valueKey: Bytes, secretId: string, versionId: string, doc: SecretDoc) =>
  seal(valueKey, enc.encode(JSON.stringify({ name: doc.name, value: doc.value })), `value:${secretId}:${versionId}`);

export async function openValue(valueKey: Bytes, secretId: string, versionId: string, sealed: string): Promise<SecretDoc> {
  let doc: unknown;
  try {
    doc = JSON.parse(text(await unseal(valueKey, sealed, `value:${secretId}:${versionId}`)));
  } catch (err) {
    if (err instanceof SecretsCryptoError) throw err;
    throw new SecretsCryptoError("damaged");
  }
  const d = doc as Partial<SecretDoc> | null;
  if (!d || typeof d.name !== "string" || typeof d.value !== "string") throw new SecretsCryptoError("damaged");
  return { name: d.name, value: d.value };
}

// ------------------------------------------------------------------------------------------ a machine

/** What a machine derives from its token. `auth` goes to the server, `wrap` never leaves the machine. */
export interface MachineKeys {
  id: string;
  auth: string;
  wrap: Bytes;
}

export async function machineKeys(id: string, secret: Bytes): Promise<MachineKeys> {
  if (secret.length !== 32) throw new SecretsCryptoError("token");
  uuidBytes(id);
  return { id, auth: b64u(await hkdf(secret, `machine/auth:${id}`)), wrap: await hkdf(secret, `machine/wrap:${id}`) };
}

/** The token a person sees once: the machine id and the machine secret. */
export function formatToken(id: string, secret: Bytes): string {
  return `${TOKEN_PREFIX}${b64u(uuidBytes(id))}_${b64u(secret)}`;
}

export function parseToken(token: string): { id: string; secret: Bytes } {
  const m = /^vxm_([A-Za-z0-9_-]{22})_([A-Za-z0-9_-]{43})$/.exec(token.trim());
  if (!m) throw new SecretsCryptoError("token");
  try {
    return { id: uuidFromBytes(unb64u(m[1])), secret: unb64u(m[2]) };
  } catch {
    throw new SecretsCryptoError("token");
  }
}

/** What the machine sends instead of its token: nothing that opens a secret. */
export function loginKey(keys: MachineKeys): string {
  return `${LOGIN_PREFIX}${b64u(uuidBytes(keys.id))}_${keys.auth}`;
}

/** The unwrap key of a machine, kept for the owner: sealed with the environment key. */
export const sealWrapKey = (keys: EnvKeys, machineId: string, wrap: Bytes) => seal(keys.enc, wrap, `machine:${machineId}`);

export const openWrapKey = (keys: EnvKeys, machineId: string, sealed: string) => unseal(keys.enc, sealed, `machine:${machineId}`);

/** The value key of one version, for one machine. */
export const wrapForMachine = (wrap: Bytes, machineId: string, secretId: string, versionId: string, valueKey: Bytes) =>
  seal(wrap, valueKey, `mk:${machineId}:${secretId}:${versionId}`);

export const unwrapForMachine = (wrap: Bytes, machineId: string, secretId: string, versionId: string, sealed: string) =>
  unseal(wrap, sealed, `mk:${machineId}:${secretId}:${versionId}`);
