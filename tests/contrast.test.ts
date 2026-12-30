import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles.css", "utf8");
const vars = Object.fromEntries([...css.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1]!, m[2]!]));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
const v = (name: string): string => {
  const hex = vars[name];
  if (!hex) throw new Error(`missing CSS variable --${name}`);
  return hex;
};

describe("colour contrast of the design tokens (WCAG 2.2)", () => {
  const surfaces = ["graphite-900", "graphite-800", "graphite-700", "night-900", "surface", "surface-2"];

  it("body text reaches AAA (7:1) on every surface", () => {
    for (const s of surfaces) expect(contrast(v("text"), v(s)), s).toBeGreaterThanOrEqual(7);
  });

  it("muted text reaches AAA (7:1) on every surface", () => {
    for (const s of surfaces) expect(contrast(v("muted"), v(s)), s).toBeGreaterThanOrEqual(7);
  });

  it("accent colours used for text and index numbers reach AAA on the card surfaces", () => {
    for (const c of ["amber", "amber-soft", "cyan", "cyan-soft"]) for (const s of ["graphite-800", "surface-2", "graphite-900"]) expect(contrast(v(c), v(s)), `${c} on ${s}`).toBeGreaterThanOrEqual(7);
  });

  it("dark label on amber (active nav, primary button, next slot) reaches AAA", () => {
    expect(contrast("#111111", v("amber"))).toBeGreaterThanOrEqual(7);
  });

  it("badge text on badge fills reaches AAA", () => {
    const badges: [string, string][] = [
      [v("amber-soft"), "#47310a"],
      [v("cyan-soft"), "#0e3a44"],
      ["#ffb3b3", "#4a1519"],
      ["#a7f3c4", "#0f3a24"],
      [v("muted"), v("graphite-700")],
    ];
    for (const [fg, bg] of badges) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(7);
  });

  it("the focus ring has at least 3:1 against every surface (WCAG 1.4.11)", () => {
    for (const s of surfaces) expect(contrast(v("focus"), v(s)), s).toBeGreaterThanOrEqual(3);
  });

  it("CSS contains the structural accessibility rules: sr-only, focus-visible, reduced motion, forced colors", () => {
    expect(css).toMatch(/\.sr-only\{/);
    expect(css).toMatch(/:focus-visible\{outline:2px solid var\(--lol-cyan\)/);
    expect(css).toMatch(/prefers-reduced-motion:reduce/);
    expect(css).toMatch(/forced-colors:active/);
    expect(css).toMatch(/--tap:44px/);
  });
});

describe("Hextech token contrast (WCAG 2.2)", () => {
  it("main text tokens reach AAA (7:1) on the near-black canvas and panels", () => {
    for (const fg of ["lol-text", "lol-gold-100", "lol-muted", "lol-gold-300"]) {
      for (const bg of ["lol-bg", "lol-panel", "lol-bg-2"]) {
        expect(contrast(v(fg), v(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it("muted-2 stays at least AA on the canvas and panel", () => {
    expect(contrast(v("lol-muted-2"), v("lol-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(v("lol-muted-2"), v("lol-panel"))).toBeGreaterThanOrEqual(4.5);
  });

  it("dark labels on metallic gold reach AAA", () => {
    expect(contrast("#010a13", v("lol-gold-200"))).toBeGreaterThanOrEqual(7);
    expect(contrast("#010a13", v("lol-gold-400"))).toBeGreaterThanOrEqual(7);
  });

  it("cyan focus, gold control borders, and side colours stay at least 3:1 on the canvas", () => {
    for (const token of ["lol-cyan", "lol-gold-500", "blue-side"]) {
      expect(contrast(v(token), v("lol-bg")), token).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(v("red-side-soft"), v("lol-bg"))).toBeGreaterThanOrEqual(7);
  });

  it("control borders reach 3:1 against the surfaces they sit on", () => {
    for (const bg of ["lol-bg", "lol-panel", "lol-raised", "lol-bg-2"]) {
      expect(contrast(v("lol-gold-400"), v(bg)), `gold-400 on ${bg}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(v("lol-gold-400"), "#07101f"), "gold-400 on input fill").toBeGreaterThanOrEqual(3);
    expect(contrast(v("lol-gold-500"), v("lol-panel")), "gold-500 on panel").toBeLessThan(3);
    expect(contrast(v("lol-gold-500"), v("lol-raised")), "gold-500 on raised").toBeLessThan(3);
    expect(contrast(v("lol-cyan"), v("lol-bg")), "focus cyan on canvas").toBeGreaterThanOrEqual(3);
    expect(contrast("#111111", "#ffffff"), "print text on white").toBeGreaterThanOrEqual(7);
    expect(css).toMatch(/input,select,textarea,\.champ,\.tab,\.role-pill\{\s*border-color:var\(--lol-gold-400\);/);
    expect(css).toMatch(/\.btn-primary:focus-visible\{[^}]*clip-path:none;[^}]*outline:3px solid var\(--lol-cyan\);/);
  });
});
