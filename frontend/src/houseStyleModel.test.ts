import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BOXES, MIN_CONTRAST, type Mode, THEME, backgrounds, contrast, isHex, luminance, mix, readable, textOn, variables } from "./houseStyleModel";

const MODES: Mode[] = ["light", "dark"];
const ACCENTS = ["#000000", "#ffffff", "#ffff00", "#00ff00", "#0000ff", "#ff0000", "#2f5bea", "#808080", "#ff8800", "#0f1218", "#7fffd4", "#5a005a"];

describe("house style", () => {
  it("changes nothing without a choice", () => {
    for (const m of MODES) expect(variables(m, null, false)).toEqual({});
  });

  it.each(ACCENTS)("keeps text, links and borders in %s readable", (accent) => {
    for (const m of MODES)
      for (const image of [false, true]) {
        const v = variables(m, accent, image);
        for (const b of backgrounds(m, image)) {
          expect(contrast(v["--primary"], b)).toBeGreaterThanOrEqual(MIN_CONTRAST);
          expect(contrast(v["--muted"] ?? THEME[m].muted, b)).toBeGreaterThanOrEqual(image ? MIN_CONTRAST : 4.4);
          expect(contrast(THEME[m].text, b)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
        for (const b of BOXES[m]) expect(contrast(v["--primary"], b)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        expect(contrast(v["--selected-fg"], v["--selected-bg"])).toBeGreaterThanOrEqual(MIN_CONTRAST);
        expect(contrast(THEME[m].text, v["--selected-bg"])).toBeGreaterThanOrEqual(MIN_CONTRAST);
        expect(contrast(v["--accent-text"], v["--accent"])).toBeGreaterThanOrEqual(MIN_CONTRAST - 0.1);
      }
  });

  it("leaves a readable colour alone and picks the button text by luminance", () => {
    expect(variables("light", "#0000ff", false)["--primary"]).toBe("#0000ff");
    expect(textOn("#ffff00")).toBe("#111318");
    expect(textOn("#0000ff")).toBe("#ffffff");
    expect(luminance("#ffffff")).toBeCloseTo(1);
    expect(mix("#ffffff", "#000000", 0.22)).toBe("#383838");
  });

  it("accepts only #rrggbb", () => {
    expect(isHex("#12aBcd")).toBe(true);
    for (const bad of ["#fff", "red", "#12345g", "#1122334", "#112233;x"]) expect(isHex(bad)).toBe(false);
  });

  const css = readFileSync(resolve(__dirname, "styles.css"), "utf-8");
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));

  it("has readable standard colours: links, warnings in red and the text on a button", () => {
    for (const m of MODES) {
      const block = (m === "light" ? css : dark).split("}")[0];
      const value = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(block)?.[1];
      for (const b of [...backgrounds(m, false), ...BOXES[m]]) {
        expect(contrast(value("primary")!, b)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        expect(contrast(value("danger")!, b)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
      expect(contrast(value("accent") ?? value("primary")!, "#ffffff")).toBeGreaterThanOrEqual(MIN_CONTRAST);
      // An image behind the page starts from the same colour.
      expect(readable(value("primary")!, backgrounds(m, true), m)).toBe(variables(m, null, true)["--primary"]);
    }
  });

  it("uses the colours of styles.css", () => {
    for (const m of MODES) {
      const block = (m === "light" ? css : dark).split("}")[0];
      const value = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(block)?.[1];
      expect({ bg: value("bg"), surface: value("surface"), surface2: value("surface-2"), text: value("text"), muted: value("muted") }).toEqual(THEME[m]);
      expect(["info-bg", "warn-bg", "bad-bg", "good-bg", "neutral-bg"].map(value)).toEqual(BOXES[m]);
    }
  });
});
