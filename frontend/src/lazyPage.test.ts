import { Suspense, act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageError } from "./components/PageError";
import { t } from "./i18n";
import { afterLoadError, page } from "./lazyPage";

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  sessionStorage.clear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reloads once after an update, but never without a connection", async () => {
  const reload = vi.fn();
  const missing = new TypeError("Failed to fetch dynamically imported module");
  vi.stubGlobal("fetch", offline);
  expect(await afterLoadError(missing, reload)).toMatchObject({ message: t("common.noConnection") });
  vi.stubGlobal("fetch", async () => new Response("", { status: 502 }));
  expect(await afterLoadError(missing, reload)).toMatchObject({ message: t("common.serverUnavailable") });
  expect(reload).not.toHaveBeenCalled();
  vi.stubGlobal("fetch", async () => new Response("ok"));
  expect(await afterLoadError(missing, reload)).toBe(missing);
  expect(await afterLoadError(missing, reload)).toBe(missing);
  expect(reload).toHaveBeenCalledTimes(1);
});

async function show(element: ReturnType<typeof createElement>) {
  const el = document.createElement("div");
  const router = createMemoryRouter([
    { errorElement: createElement(PageError), children: [{ path: "/", element: createElement(Suspense, { fallback: "…" }, element) }] },
  ]);
  const root = createRoot(el);
  await act(async () => root.render(createElement(RouterProvider, { router })));
  return { el, click: () => act(async () => el.querySelector("button")!.click()), done: () => act(async () => root.unmount()) };
}

it("offers to try again when a page could not be loaded", async () => {
  let up = false;
  vi.stubGlobal("fetch", offline);
  const load = vi.fn(async () => (up ? { Hello: () => createElement("p", null, "hello") } : offline()));
  const { el, click, done } = await show(createElement(page(load, "Hello")));
  await vi.waitFor(() => expect(el.textContent).toContain(t("common.noConnection")));
  const before = load.mock.calls.length;
  await click();
  expect(load.mock.calls.length).toBe(before + 1);
  expect(el.textContent).toContain(t("shell.pageError.title"));
  up = true;
  await click();
  expect(el.textContent).toBe("hello");
  await done();
});

it("shows a page that fails in words, without the technical error", async () => {
  const Broken = () => {
    throw new Error("x is undefined");
  };
  const { el, done } = await show(createElement(Broken));
  expect(el.textContent).toContain(t("shell.pageError.title"));
  expect(el.textContent).not.toContain("undefined");
  await done();
});
