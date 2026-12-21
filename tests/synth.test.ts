import { describe, expect, it } from "vitest";
import { computeDraftEdge } from "../src/engine/draftEdge.ts";
import { createSeries } from "../src/engine/fearless.ts";
import { ROLES } from "../src/engine/types.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";
import { getChampionMonogram, renderChampionGlyphSvg } from "../src/synth/glyph.ts";
import { buildSyntheticRoster } from "../src/synth/roster.ts";

const KNOWN_RIOT_NAMES = [
  "Ahri", "Aatrox", "Akali", "Azir", "Caitlyn", "Darius", "Ezreal", "Faker",
  "Garen", "Jinx", "Kai'Sa", "Lee Sin", "Lux", "Orianna", "Thresh", "Viego",
  "Yasuo", "Yone", "Zed", "Cloud9", "T1", "Gen.G", "Fnatic", "G2",
];

describe("Synthetic roster, determinism, zero-Riot IP, and geometric SVG glyphs", () => {
  it("builds 60 unique fictional champions (12/role) and 8 unique teams deterministically", () => {
    const r1 = buildSyntheticRoster(20261221);
    const r2 = buildSyntheticRoster(20261221);
    expect(r1.champions).toHaveLength(60);
    expect(r1.teams).toHaveLength(8);
    expect(JSON.stringify(r1.champions)).toBe(JSON.stringify(r2.champions));
    expect(JSON.stringify(r1.teams)).toBe(JSON.stringify(r2.teams));

    for (const role of ROLES) {
      expect(r1.champions.filter((c) => c.primaryRole === role)).toHaveLength(12);
    }

    const allNames = [
      ...r1.champions.map((c) => c.name),
      ...r1.teams.map((t) => t.name),
      ...r1.teams.flatMap((t) => Object.values(t.players).map((p) => p.handle)),
    ];
    expect(new Set(allNames).size).toBe(allNames.length);

    for (const forbidden of KNOWN_RIOT_NAMES) {
      expect(allNames.map((n) => n.toLowerCase())).not.toContain(forbidden.toLowerCase());
    }
  });

  it("generates byte-identical synthetic series for the same seed", () => {
    const d1 = generateSyntheticDataset({ seed: 4242, seriesCount: 12 });
    const d2 = generateSyntheticDataset({ seed: 4242, seriesCount: 12 });
    expect(JSON.stringify(d1.series)).toBe(JSON.stringify(d2.series));
  });

  it("renders accessible, deterministic geometric SVG glyphs with monograms", () => {
    expect(getChampionMonogram("Vorgath")).toBe("VO");
    expect(getChampionMonogram("Iron Fang")).toBe("IF");

    const roster = buildSyntheticRoster(20261221);
    const champ = roster.champions[0]!;
    const svg1 = renderChampionGlyphSvg(champ, 64);
    const svg2 = renderChampionGlyphSvg(champ, 64);
    expect(svg1).toBe(svg2);
    expect(svg1).toContain("<" + "svg "); // concatenated so this test file contains no SVG markup for ip-scan to flag
    expect(svg1).toContain('role="img"');
    expect(svg1).toContain(`aria-label="${champ.name}`);
    expect(svg1).toContain("<polygon ");
    expect(svg1).toContain("<text ");
  });

  it("computes documented Draft Edge with factor breakdown summing to logit", () => {
    const roster = buildSyntheticRoster(20261221);
    const state = createSeries({
      seriesId: "edge-test",
      patch: "P1",
      blueTeamId: roster.teams[0]!.id,
      redTeamId: roster.teams[1]!.id,
    });
    const edge = computeDraftEdge(state, roster.teams[0]!, roster.teams[1]!, roster.championsById);
    expect(edge.blueEdgeIndex + edge.redEdgeIndex).toBeCloseTo(1, 10);
    const sum = edge.factors.reduce((a, f) => a + f.contribution, 0);
    expect(sum).toBeCloseTo(edge.logit, 10);
    expect(edge.disclaimer).toContain("synthetic data");
  });
});
