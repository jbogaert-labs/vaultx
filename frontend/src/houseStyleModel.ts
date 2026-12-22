// House style: what follows from one accent colour. An administrator picks any colour; text, links
// and borders in it stay readable (WCAG, at least 4.5:1) in dark and in light, also on the slightly
// see-through panels over a background image. Pure functions, see houseStyleModel.test.ts.

export type Mode = "light" | "dark";

/** The theme colours of styles.css that the calculation needs (a test keeps both the same). */
export const THEME: Record<Mode, { bg: string; surface: string; surface2: string; text: string; muted: string }> = {
  light: { bg: "#f5f6f8", surface: "#ffffff", surface2: "#f0f2f5", text: "#1b1f27", muted: "#646e83" },
  dark: { bg: "#0f1218", surface: "#171b23", surface2: "#1e232d", text: "#e6e8ec", muted: "#98a2b3" },
};

/** The coloured boxes (info, warning, error, neutral): links stand on those too. */
export const BOXES: Record<Mode, string[]> = {
  light: ["#e8eefe", "#fdf3dc", "#fde8e7", "#e6f6ec", "#eef0f3"],
  dark: ["#17234a", "#33270b", "#3a1513", "#12301f", "#232936"],
};

export const PANEL_OPACITY = 0.9;
export const BAR_OPACITY = 0.82;
export const SELECTED_SHARE = 0.22;
export const MIN_CONTRAST = 4.5;
const NEAR_BLACK = "#111318";

export const isHex = (value: string): boolean => /^#[0-9a-f]{6}$/i.test(value);

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]): string => "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");

/** `share` of `a` over `b`. */
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [channels(a), channels(b)];
  return toHex(x.map((c, i) => c * share + y[i] * (1 - share)));
}

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text on a button in the accent colour. */
export const textOn = (accent: string): string => (luminance(accent) > 0.179 ? NEAR_BLACK : "#ffffff");

/** `color`, moved towards black (light) or white (dark) just until it is readable on every background. */
export function readable(color: string, backgrounds: string[], mode: Mode): string {
  const end = mode === "light" ? "#000000" : "#ffffff";
  for (let step = 0; step <= 100; step += 2) {
    const candidate = mix(end, color, step / 100);
    if (backgrounds.every((b) => contrast(candidate, b) >= MIN_CONTRAST)) return candidate;
  }
  return end;
}

/** Everything text can stand on. With an image the worst case counts: black or white behind the panel. */
export function backgrounds(mode: Mode, image: boolean): string[] {
  const c = THEME[mode];
  const plain = [c.bg, c.surface, c.surface2];
  if (!image) return plain;
  const behind = ["#000000", "#ffffff"];
  return [
    ...plain,
    ...behind.map((b) => mix(c.bg, b, PANEL_OPACITY)),
    ...behind.map((b) => mix(c.surface, b, BAR_OPACITY)),
  ];
}

/** The CSS variables to set; empty without a house style, so everything looks as it always did. */
export function variables(mode: Mode, accent: string | null, image: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const all = backgrounds(mode, image);
  if (image) out["--muted"] = readable(THEME[mode].muted, all, mode);
  if (!accent || !isHex(accent)) {
    if (image) out["--primary"] = readable(mode === "light" ? "#2f5bea" : "#5b80f5", all, mode);
    return out;
  }
  const selected = mix(accent, THEME[mode].bg, SELECTED_SHARE);
  out["--accent"] = accent;
  out["--accent-text"] = textOn(accent);
  out["--primary"] = readable(accent, [...all, ...BOXES[mode]], mode);
  out["--selected-bg"] = selected;
  out["--selected-fg"] = readable(accent, [selected], mode);
  return out;
}
