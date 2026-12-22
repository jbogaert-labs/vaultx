// Applies the house style (accent colour, background, logo) and dark or light to the page. The last
// known style is remembered in this browser, so a reload does not flash the standard colours first.

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "./api/client";
import { type Mode, isHex, variables } from "./houseStyleModel";

export interface HouseStyle {
  accent: string | null;
  background_on: boolean;
  background: string | null;
  logo: string | null;
}

export type Theme = "dark" | "light" | null;

declare global {
  interface Window {
    /** public/theme.js */
    vaultxApplyTheme?: () => void;
  }
}

export const HOUSE_STYLE_KEY = ["house-style"];
const STYLE_STORE = "vaultx.houseStyle";
const THEME_STORE = "vaultx.theme";
const NAMES = ["--muted", "--accent", "--accent-text", "--primary", "--selected-bg", "--selected-fg", "--page-image"];
const STANDARD: HouseStyle = { accent: null, background_on: true, background: null, logo: null };

let current: HouseStyle = STANDARD;

export const mode = (): Mode => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** An image of this server only: the address ends up in a CSS url(). */
const own = (url: unknown): string | null =>
  typeof url === "string" && /^\/api\/v1\/house-style\/(logo|background)\?v=[0-9a-f]+$/.test(url) ? url : null;

export function applyHouseStyle(style: HouseStyle): void {
  current = style;
  const root = document.documentElement;
  const image = style.background_on ? own(style.background) : null;
  const values = variables(mode(), style.accent, !!image);
  if (image) values["--page-image"] = `url("${image}")`;
  for (const name of NAMES) {
    if (values[name]) root.style.setProperty(name, values[name]);
    else root.style.removeProperty(name);
  }
  root.toggleAttribute("data-page-image", !!image);
  root.toggleAttribute("data-accent", !!values["--accent"]);
}

function remembered(): HouseStyle {
  try {
    const v = JSON.parse(localStorage.getItem(STYLE_STORE) ?? "null") as Partial<HouseStyle> | null;
    if (!v) return STANDARD;
    return {
      accent: typeof v.accent === "string" && isHex(v.accent) ? v.accent : null,
      background_on: v.background_on !== false,
      background: own(v.background),
      logo: own(v.logo),
    };
  } catch {
    return STANDARD;
  }
}

function remember(style: HouseStyle): void {
  try {
    localStorage.setItem(STYLE_STORE, JSON.stringify(style));
  } catch {
    // No storage: the colours appear a moment later.
  }
}

/** Once, before the first render. */
export function startHouseStyle(): void {
  window.addEventListener("vaultx-theme", () => applyHouseStyle(current));
  applyHouseStyle(remembered());
}

/** The style of this installation; the page that uses this shows it. */
export function useHouseStyle(): HouseStyle {
  const { data } = useQuery({
    queryKey: HOUSE_STYLE_KEY,
    queryFn: () => api.get<HouseStyle>("/api/v1/house-style"),
    staleTime: 60_000,
    retry: false,
  });
  useEffect(() => {
    if (!data) return;
    remember(data);
    applyHouseStyle(data);
  }, [data]);
  return data ?? current;
}

export function setTheme(theme: Theme): void {
  try {
    if (theme) localStorage.setItem(THEME_STORE, theme);
    else localStorage.removeItem(THEME_STORE);
  } catch {
    // No storage: the choice applies after the next login.
  }
  window.vaultxApplyTheme?.();
}
