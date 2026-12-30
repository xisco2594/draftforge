/**
 * Deterministic geometric SVG champion glyph generator.
 * Base implementation generated locally by Strata 0.2.36 (qwen4-35b-a3b-ud-q5_k_xl);
 * refined for multi-word monogram extraction, quote escaping, and monospace font stack.
 */
import type { Champion, Role } from "../engine/types.ts";
import { hashStringToUint32 } from "./prng.ts";

export const ROLE_COLORS: Readonly<
  Record<Role, { readonly primary: string; readonly accent: string; readonly label: string }>
> = {
  top: { primary: "#172133", accent: "#60a5fa", label: "Top" },
  jungle: { primary: "#11241e", accent: "#34d399", label: "Jungle" },
  mid: { primary: "#231930", accent: "#c084fc", label: "Mid" },
  bot: { primary: "#2b1620", accent: "#fb7185", label: "Bot" },
  support: { primary: "#122230", accent: "#38bdf8", label: "Support" },
};

const HEX_POINTS: ReadonlyArray<readonly [number, number]> = [
  [32, 3],
  [57.16, 17.5],
  [57.16, 46.5],
  [32, 61],
  [6.84, 46.5],
  [6.84, 17.5],
];

function hexPointsString(): string {
  return HEX_POINTS.map((p) => `${p[0]},${p[1]}`).join(" ");
}

function pointOnHex(t: number): readonly [number, number] {
  const scaled = (((t % 1) + 1) % 1) * 6;
  const index = Math.min(5, Math.floor(scaled));
  const a = HEX_POINTS[index] ?? HEX_POINTS[0] ?? [32, 3];
  const b = HEX_POINTS[(index + 1) % 6] ?? HEX_POINTS[0] ?? [32, 3];
  const frac = scaled - index;
  return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildInnerLines(seed: number): string {
  const parts: string[] = [];
  const count = 3 + (seed % 3);
  for (let i = 0; i < count; i += 1) {
    const t1 = ((seed >>> (i * 3)) % 600) / 600;
    const t2 = ((seed >>> (i * 5 + 2)) % 600) / 600;
    const a = pointOnHex(t1);
    const b = pointOnHex(t2 + 0.5);
    parts.push(
      `<line x1="${round2(a[0])}" y1="${round2(a[1])}" x2="${round2(b[0])}" y2="${round2(b[1])}" stroke="currentColor" stroke-width="1" stroke-opacity="0.45" fill="none"/>`
    );
  }
  const innerScale = 0.42 + ((seed >>> 7) % 20) / 100;
  const inner = HEX_POINTS.map(
    ([x, y]) => `${round2(32 + (x - 32) * innerScale)},${round2(32 + (y - 32) * innerScale)}`
  ).join(" ");
  parts.push(
    `<polygon points="${inner}" stroke="currentColor" stroke-width="1" stroke-opacity="0.35" fill="none"/>`
  );
  return parts.join("");
}

function buildRoleEmblem(role: Role, accent: string): string {
  const stroke = `stroke="${accent}" stroke-width="1.5" fill="none"`;
  switch (role) {
    case "top":
      return `<polygon points="32,44 24,54 40,54" ${stroke}/>`;
    case "jungle":
      return `<polygon points="32,44 38,50 32,56 26,50" ${stroke}/>`;
    case "mid":
      return `<polygon points="32,43 39,49 32,55 25,49" ${stroke}/><line x1="32" y1="43" x2="32" y2="55" stroke="${accent}" stroke-width="1"/>`;
    case "bot":
      return `<circle cx="32" cy="49" r="6" ${stroke}/><circle cx="32" cy="49" r="2" fill="${accent}"/>`;
    case "support":
      return `<path d="M32 55 L26 49 A4 4 0 0 1 32 45 A4 4 0 0 1 38 49 Z" ${stroke}/>`;
  }
}

export function getChampionMonogram(name: string): string {
  const words = name
    .trim()
    .split(/[^A-Za-z0-9]+/u)
    .filter((word) => word.length > 0);
  if (words.length === 0) {
    return "??";
  }
  if (words.length >= 2) {
    const a = (words[0] ?? "").charAt(0).toUpperCase();
    const b = (words[1] ?? "").charAt(0).toUpperCase();
    return (a + b).padEnd(2, "X");
  }
  const first = words[0] ?? "";
  return first.slice(0, 2).toUpperCase().padEnd(2, "X");
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderChampionGlyphSvg(
  champion: Pick<Champion, "id" | "name" | "primaryRole">,
  size = 64
): string {
  const colors = ROLE_COLORS[champion.primaryRole];
  const monogram = getChampionMonogram(champion.name);
  const seed = hashStringToUint32(champion.id);
  const label = escapeXml(`${champion.name} (${colors.label})`);
  const safeSize = Number.isFinite(size) && size > 0 ? Math.floor(size) : 64;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${safeSize}" height="${safeSize}" viewBox="0 0 64 64" role="img" aria-label="${label}">`,
    `<title>${label}</title>`,
    `<polygon points="${hexPointsString()}" fill="${colors.primary}" stroke="${colors.accent}" stroke-width="2" stroke-linejoin="round"/>`,
    `<g color="${colors.accent}">${buildInnerLines(seed)}</g>`,
    buildRoleEmblem(champion.primaryRole, colors.accent),
    `<text class="glyph-art" aria-hidden="true" x="32" y="30" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" font-weight="700" fill="${colors.accent}">${escapeXml(monogram)}</text>`,
    `</svg>`,
  ].join("");
}
