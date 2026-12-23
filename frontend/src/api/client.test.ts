import { afterEach, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { api, canRetry } from "./client";

const answer = (r: () => Response) => vi.stubGlobal("fetch", async () => r());
const failure = () => api.get("/api/v1/x").then(() => null, (e: unknown) => e);

afterEach(() => vi.unstubAllGlobals());

it("says in words that there is no connection", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const err = await failure();
  expect(err).toMatchObject({ status: 0, code: "no_connection", message: t("common.noConnection") });
  expect(canRetry(err)).toBe(true);
});

it("translates the error page of a proxy", async () => {
  const cases = { 413: "common.tooLarge", 429: "common.tooMany", 502: "common.serverUnavailable", 503: "common.serverUnavailable", 504: "common.tookTooLong" };
  for (const [status, key] of Object.entries(cases)) {
    answer(() => new Response("<html>x</html>", { status: Number(status) }));
    expect(await failure()).toMatchObject({ status: Number(status), message: t(key) });
  }
  answer(() => new Response("", { status: 500 }));
  expect(await failure()).toMatchObject({ message: t("common.serverError", { status: 500 }) });
});

it("keeps the text of Vault-X itself", async () => {
  answer(() => new Response(JSON.stringify({ error: "conflict", detail: "Already exists" }), { status: 409 }));
  expect(await failure()).toMatchObject({ status: 409, code: "conflict", message: "Already exists" });
});

it("does not take a web page for data", async () => {
  answer(() => new Response("<html>login</html>", { status: 200 }));
  expect(await failure()).toMatchObject({ code: "no_json" });
  answer(() => new Response("", { status: 200 }));
  expect(await api.get("/api/v1/x")).toEqual({});
});
