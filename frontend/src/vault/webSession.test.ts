// The web vault session in the browser: refreshing the access token, a lost connection and locking.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VaultStatus } from "../api/types";
import { t } from "../i18n";
import { WebVaultProvider, useWebVault } from "./webSession";

vi.mock("./crypto", () => ({
  deriveLogin: async () => ({ masterKey: new Uint8Array(32), loginHash: "hash" }),
  openUserKey: async () => ({ enc: "key" }),
}));

const status = { email: "a@example.com", kdf_salt: "a@example.com", kdf: 0, kdf_iterations: 600000 } as VaultStatus;
const json = (code: number, data: unknown) => new Response(JSON.stringify(data), { status: code });

let vault: ReturnType<typeof useWebVault>;
const report = (v: typeof vault) => {
  vault = v;
};
let root: Root;
let answers: { token: () => Promise<Response>; valid: string };
let refreshes: number;

function Probe() {
  report(useWebVault());
  return null;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  refreshes = 0;
  answers = { token: async () => json(200, { access_token: "new" }), valid: "first" };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "/identity/connect/token") {
      if (String(init.body).includes("grant_type=password"))
        return json(200, { access_token: "first", refresh_token: "r", Key: "k" });
      refreshes++;
      return answers.token();
    }
    const auth = (init.headers as Record<string, string>).Authorization;
    return auth === `Bearer ${answers.valid}` ? json(200, { ok: true }) : json(401, { message: "expired" });
  });
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(WebVaultProvider, null, createElement(Probe)))),
  );
  await act(() => vault.unlock(status, "pw"));
  expect(vault.key).not.toBeNull();
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("refreshes once for requests at the same time", async () => {
  answers.valid = "new";
  await act(async () => {
    expect(await Promise.all([1, 2, 3].map(() => vault.request("GET", "/api/sync")))).toHaveLength(3);
  });
  expect(refreshes).toBe(1);
  expect(vault.key).not.toBeNull();
});

it("stays unlocked when the server cannot be asked for a new token", async () => {
  answers.valid = "new";
  for (const token of [
    async () => new Response("<html>502</html>", { status: 502 }),
    async () => json(429, { error: "slow_down" }),
    async () => Promise.reject(new TypeError("Failed to fetch")),
  ]) {
    answers.token = token;
    await act(async () => {
      await expect(vault.request("GET", "/api/sync")).rejects.toThrow();
    });
    expect(vault.key).not.toBeNull();
  }
  answers.token = async () => json(200, { access_token: "new" });
  await act(async () => void (await vault.request("GET", "/api/sync")));
});

it("locks when the server refuses the session", async () => {
  answers.valid = "new";
  answers.token = async () => json(400, { error: "invalid_grant" });
  await act(async () => {
    await expect(vault.request("GET", "/api/sync")).rejects.toMatchObject({ status: 401 });
  });
  expect(vault.key).toBeNull();
  expect(vault.lockReason).toBe(t("vault.session.expired"));
});

it("stays locked when a refresh that was under way finishes later", async () => {
  answers.valid = "new";
  let finish!: (r: Response) => void;
  answers.token = () => new Promise((resolve) => (finish = resolve));
  let request!: Promise<unknown>;
  await act(async () => {
    request = vault.request("GET", "/api/sync").catch((e: unknown) => e);
    await vi.waitFor(() => expect(refreshes).toBe(1));
  });
  await act(async () => vault.lock("by hand"));
  await act(async () => {
    finish(json(200, { access_token: "new" }));
    expect(await request).toMatchObject({ status: 401 });
  });
  expect(vault.key).toBeNull();
  expect(vault.lockReason).toBe("by hand");
});

it("gives a readable text for the error page of a proxy", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html>504</html>", { status: 504 }));
  await act(async () => {
    await expect(vault.request("GET", "/api/sync")).rejects.toMatchObject({ status: 504, message: t("common.tookTooLong") });
  });
});
