import { describe, expect, it } from "vitest";
import {
  NAME,
  SecretsCryptoError,
  b64u,
  envKeys,
  formatToken,
  loginKey,
  machineKeys,
  nameHash,
  openName,
  openValue,
  openValueKey,
  openWrapKey,
  parseToken,
  randomBytes,
  seal,
  sealName,
  sealValue,
  sealValueKey,
  sealWrapKey,
  unb64u,
  unseal,
  unwrapForMachine,
  uuidBytes,
  uuidFromBytes,
  wrapForMachine,
} from "./crypto";
// Made by the independent Python implementation in backend/tests/test_app_secrets.py, which checks it too.
import vectors from "./vectors.json";

const damaged = { name: "SecretsCryptoError", code: "damaged" };

describe("app secrets: keys and formats", () => {
  it("opens what the Python implementation sealed", async () => {
    const { environment, secret, machine } = vectors;
    const keys = await envKeys(unb64u(environment.key));
    expect(b64u(keys.enc)).toBe(environment.enc_key);
    expect(await nameHash(keys, secret.name)).toBe(secret.name_hash);
    expect(await openName(keys, secret.id, secret.name_enc)).toBe(secret.name);
    const valueKey = await openValueKey(keys, secret.id, secret.version_id, secret.key_enc);
    expect(await openValue(valueKey, secret.id, secret.version_id, secret.value_enc)).toEqual({
      name: secret.name,
      value: secret.value,
    });

    const { id, secret: machineSecret } = parseToken(machine.token);
    expect(id).toBe(machine.id);
    expect(formatToken(id, machineSecret)).toBe(machine.token);
    const m = await machineKeys(id, machineSecret);
    expect(loginKey(m)).toBe(machine.login);
    expect(b64u(await openWrapKey(keys, id, machine.wrap_key_enc))).toBe(b64u(m.wrap));
    const forMachine = await unwrapForMachine(m.wrap, id, secret.id, secret.version_id, machine.key_wrapped);
    expect(b64u(forMachine)).toBe(b64u(valueKey));
  });

  it("seals and opens, and refuses the wrong key, place or format", async () => {
    const key = randomBytes(32);
    const sealed = await seal(key, new TextEncoder().encode("geheim"), "place:1");
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/);
    expect(new TextDecoder().decode(await unseal(key, sealed, "place:1"))).toBe("geheim");
    expect(await seal(key, new TextEncoder().encode("geheim"), "place:1")).not.toBe(sealed);
    await expect(unseal(key, sealed, "place:2")).rejects.toMatchObject(damaged);
    await expect(unseal(randomBytes(32), sealed, "place:1")).rejects.toMatchObject(damaged);
    const [v, nonce, ct] = sealed.split(".");
    const flipped = `${v}.${nonce}.${ct.slice(0, -2)}${ct.endsWith("AA") ? "BB" : "AA"}`;
    await expect(unseal(key, flipped, "place:1")).rejects.toMatchObject(damaged);
    for (const bad of ["", "v2.a.b", "v1.abc", `v1.${nonce}`, `v1.${nonce}.AAAA`, `2.${nonce}|${ct}|x`, `v1.${nonce}.${ct}=`]) {
      await expect(unseal(key, bad, "place:1")).rejects.toMatchObject({ code: "format" });
    }
    await expect(seal(randomBytes(16), new Uint8Array(1), "x")).rejects.toBeInstanceOf(SecretsCryptoError);
  });

  it("binds every ciphertext to its secret, version and machine", async () => {
    const keys = await envKeys(randomBytes(32));
    const other = await envKeys(randomBytes(32));
    const [s1, s2, v1, v2] = [1, 2, 3, 4].map(() => crypto.randomUUID());
    const name = await sealName(keys, s1, "DB_PASSWORD");
    expect(await openName(keys, s1, name)).toBe("DB_PASSWORD");
    await expect(openName(keys, s2, name)).rejects.toMatchObject(damaged);
    await expect(openName(other, s1, name)).rejects.toMatchObject(damaged);

    const valueKey = randomBytes(32);
    const sealedKey = await sealValueKey(keys, s1, v1, valueKey);
    expect(sealedKey).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{64}$/);
    expect(b64u(await openValueKey(keys, s1, v1, sealedKey))).toBe(b64u(valueKey));
    await expect(openValueKey(keys, s1, v2, sealedKey)).rejects.toMatchObject(damaged);
    await expect(openValueKey(keys, s2, v1, sealedKey)).rejects.toMatchObject(damaged);

    const value = await sealValue(valueKey, s1, v1, { name: "DB_PASSWORD", value: "p@ss\n'\"$ €" });
    expect(await openValue(valueKey, s1, v1, value)).toEqual({ name: "DB_PASSWORD", value: "p@ss\n'\"$ €" });
    // The value of one secret cannot be served as the value of another, or as another version.
    await expect(openValue(valueKey, s2, v1, value)).rejects.toMatchObject(damaged);
    await expect(openValue(valueKey, s1, v2, value)).rejects.toMatchObject(damaged);
    // A name is not a value and the other way round.
    await expect(openValue(keys.enc, s1, v1, name)).rejects.toMatchObject(damaged);

    const [m1, m2] = [crypto.randomUUID(), crypto.randomUUID()];
    const a = await machineKeys(m1, randomBytes(32));
    const b = await machineKeys(m2, randomBytes(32));
    const forA = await wrapForMachine(a.wrap, m1, s1, v1, valueKey);
    expect(b64u(await unwrapForMachine(a.wrap, m1, s1, v1, forA))).toBe(b64u(valueKey));
    await expect(unwrapForMachine(b.wrap, m2, s1, v1, forA)).rejects.toMatchObject(damaged);
    await expect(unwrapForMachine(a.wrap, m2, s1, v1, forA)).rejects.toMatchObject(damaged);
    await expect(unwrapForMachine(a.wrap, m1, s2, v1, forA)).rejects.toMatchObject(damaged);
    await expect(unwrapForMachine(a.wrap, m1, s1, v2, forA)).rejects.toMatchObject(damaged);
    const escrow = await sealWrapKey(keys, m1, a.wrap);
    expect(b64u(await openWrapKey(keys, m1, escrow))).toBe(b64u(a.wrap));
    await expect(openWrapKey(keys, m2, escrow)).rejects.toMatchObject(damaged);
  });

  it("derives a login key that says nothing about the unwrap key or the token", async () => {
    const id = crypto.randomUUID();
    const secret = randomBytes(32);
    const keys = await machineKeys(id, secret);
    const token = formatToken(id, secret);
    expect(token).toMatch(/^vxm_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}$/);
    expect(loginKey(keys)).toMatch(/^vxma_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}$/);
    expect(loginKey(keys)).not.toContain(b64u(secret));
    expect(keys.auth).not.toBe(b64u(keys.wrap));
    // The same secret under another machine id gives other keys.
    const moved = await machineKeys(crypto.randomUUID(), secret);
    expect(moved.auth).not.toBe(keys.auth);
    expect(b64u(moved.wrap)).not.toBe(b64u(keys.wrap));
    expect(parseToken(`  ${token}\n`)).toEqual({ id, secret });
    for (const bad of ["", "vxm_", loginKey(keys), token.slice(0, -1), `${token}A`, token.replace("vxm_", "vxk_")]) {
      expect(() => parseToken(bad)).toThrow(SecretsCryptoError);
    }
    await expect(machineKeys(id, randomBytes(16))).rejects.toMatchObject({ code: "token" });
  });

  it("converts ids and base64url", () => {
    const id = "0d0d0d0d-0000-4000-8000-000000000004";
    expect(uuidFromBytes(uuidBytes(id))).toBe(id);
    expect(() => uuidBytes("0D0D0D0D-0000-4000-8000-000000000004")).toThrow(SecretsCryptoError);
    expect(() => uuidBytes("niet-een-id")).toThrow(SecretsCryptoError);
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect([...unb64u(b64u(bytes))]).toEqual([...bytes]);
    expect(b64u(bytes)).not.toMatch(/[+/=]/);
    expect(() => unb64u("a+b/")).toThrow(SecretsCryptoError);
  });

  it("accepts names of environment variables only", () => {
    for (const ok of ["A", "_x", "DB_PASSWORD", "a1", "A".repeat(128)]) expect(NAME.test(ok)).toBe(true);
    for (const bad of ["", "1A", "A-B", "A B", "A=B", "É", "A\n", "A".repeat(129), "A.B"]) expect(NAME.test(bad)).toBe(false);
  });
});
