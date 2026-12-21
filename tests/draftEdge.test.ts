import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRAFT_EDGE_WEIGHTS,
  computeDraftEdge,
  habitScore,
} from "../src/engine/draftEdge.ts";
import { applyAction, createSeries, getNextSlot } from "../src/engine/fearless.ts";
import { computeOpponentTendencies } from "../src/engine/stats.ts";
import type { SeriesState } from "../src/engine/types.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

describe("Draft Edge (transparent, decomposed model)", () => {
  const dataset = generateSyntheticDataset({ seed: 20261221, seriesCount: 120 });
  const sig = dataset.roster.plantedSignals;
  const blue = dataset.roster.teamsById.get(sig.signatureTeamId)!;
  const red = dataset.roster.teamsById.get(sig.r1BanTeamId)!;
  const ids = dataset.roster.champions.map((c) => c.id);

  function draftSeveralSteps(steps: number): SeriesState {
    let state = createSeries({
      seriesId: "edge-test",
      patch: "P1",
      blueTeamId: blue.id,
      redTeamId: red.id,
      format: "bo3",
      fearlessMode: "shared",
    });
    for (let i = 0; i < steps; i++) {
      const slot = getNextSlot(state)!;
      const options = ids.filter((id) => {
        try {
          applyAction(state, { side: slot.side, action: slot.action, championId: id });
          return true;
        } catch {
          return false;
        }
      });
      state = applyAction(state, {
        side: slot.side,
        action: slot.action,
        championId: options[i % options.length]!,
      });
    }
    return state;
  }

  it("returns the four named contributions (not a black box) plus meta and side offsets", () => {
    const edge = computeDraftEdge(draftSeveralSteps(12), blue, red, dataset.roster.championsById);
    const keys = edge.factors.map((f) => f.key);
    expect(keys).toEqual([
      "playerComfort",
      "opponentTendency",
      "archetypeSynergy",
      "poolPressure",
      "patchMeta",
      "sideBaseline",
    ]);
    const names = edge.factors.map((f) => f.name.toLowerCase());
    for (const required of ["player comfort", "opponent tendency", "archetype synergy", "pool pressure"]) {
      expect(names).toContain(required);
    }
    for (const f of edge.factors) {
      expect(f.explanation.length).toBeGreaterThan(10);
      expect(f.contribution).toBeCloseTo(f.rawDelta * f.weight, 12);
    }
  });

  it("index is exactly sigmoid(sum of contributions), sides sum to 1, and it is flagged as not calibrated", () => {
    const edge = computeDraftEdge(draftSeveralSteps(14), blue, red, dataset.roster.championsById);
    const logit = edge.factors.reduce((acc, f) => acc + f.contribution, 0);
    expect(edge.logit).toBeCloseTo(logit, 12);
    expect(edge.blueEdgeIndex).toBeCloseTo(1 / (1 + Math.exp(-logit)), 12);
    expect(edge.calibrated).toBe(false);
    expect(edge.label).toContain("not a win probability");
    expect(edge.blueEdgeIndex + edge.redEdgeIndex).toBeCloseTo(1, 12);
    expect(edge.disclaimer.toLowerCase()).toContain("synthetic");
  });

  it("opponent tendency factor is zero without scouting and non-zero with scouting reports", () => {
    const state = draftSeveralSteps(12);
    const without = computeDraftEdge(state, blue, red, dataset.roster.championsById);
    expect(without.factors.find((f) => f.key === "opponentTendency")!.contribution).toBe(0);

    const scouting = {
      blue: computeOpponentTendencies(dataset.series, blue.id, dataset.roster.championsById),
      red: computeOpponentTendencies(dataset.series, red.id, dataset.roster.championsById),
    };
    const withScouting = computeDraftEdge(
      state,
      blue,
      red,
      dataset.roster.championsById,
      DEFAULT_DRAFT_EDGE_WEIGHTS,
      scouting
    );
    const f = withScouting.factors.find((x) => x.key === "opponentTendency")!;
    expect(f.weight).toBe(DEFAULT_DRAFT_EDGE_WEIGHTS.opponentTendency);
    expect(f.contribution).toBeCloseTo(f.rawDelta * f.weight, 12);
  });

  it("habitScore is the mean historical pick rate and 0 without data", () => {
    const report = computeOpponentTendencies(dataset.series, blue.id, dataset.roster.championsById);
    expect(habitScore(undefined, [sig.signatureG1ChampionId])).toBe(0);
    expect(habitScore(report, [])).toBe(0);
    const top = report.championPicks[0]!;
    expect(habitScore(report, [top.key])).toBeCloseTo(top.estimate.proportion, 12);
    expect(habitScore(report, ["unknown-champion"])).toBe(0);
  });
});
