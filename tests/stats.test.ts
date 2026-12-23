import { describe, expect, it } from "vitest";
import { DEFAULT_Z_95, computeOpponentTendencies, wilsonInterval } from "../src/engine/stats.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

describe("Wilson 95% CI and small-sample warnings", () => {
  it("handles edge cases (n=0, k=0, k=n) and flags insufficientSample when n < 8", () => {
    const empty = wilsonInterval(0, 0);
    expect(empty.total).toBe(0);
    expect(empty.proportion).toBe(0);
    expect(empty.lower).toBe(0);
    expect(empty.upper).toBe(0);
    expect(empty.insufficientSample).toBe(true);

    const small = wilsonInterval(3, 5);
    expect(small.insufficientSample).toBe(true);
    expect(small.lower).toBeGreaterThan(0);
    expect(small.lower).toBeLessThan(small.proportion);
    expect(small.upper).toBeGreaterThan(small.proportion);
    expect(small.upper).toBeLessThan(1);

    const allWins = wilsonInterval(20, 20);
    expect(allWins.insufficientSample).toBe(false);
    expect(allWins.proportion).toBe(1);
    expect(allWins.upper).toBe(1);
    expect(allWins.lower).toBeGreaterThan(0.8);

    const noWins = wilsonInterval(0, 20);
    expect(noWins.proportion).toBe(0);
    expect(noWins.lower).toBe(0);
    expect(noWins.upper).toBeLessThan(0.2);
  });

  it("uses the 95% two-sided z and matches reference Wilson bounds at the edges", () => {
    expect(DEFAULT_Z_95).toBeCloseTo(1.96, 2);
    // Reference values: Wilson 95% for 0/20 -> [0, 0.1611], 20/20 -> [0.8389, 1], 0/1 -> [0, 0.7935], 1/1 -> [0.2065, 1]
    const k0 = wilsonInterval(0, 20);
    expect(k0.lower).toBe(0);
    expect(k0.upper).toBeCloseTo(0.1611, 3);
    const kn = wilsonInterval(20, 20);
    expect(kn.upper).toBe(1);
    expect(kn.lower).toBeCloseTo(0.8389, 3);
    const one0 = wilsonInterval(0, 1);
    expect(one0.upper).toBeCloseTo(0.7935, 3);
    expect(one0.insufficientSample).toBe(true);
    const one1 = wilsonInterval(1, 1);
    expect(one1.lower).toBeCloseTo(0.2065, 3);
    // n = 0: no interval, flagged insufficient, smoothed prior stays at 0.5
    const n0 = wilsonInterval(0, 0);
    expect(n0.betaSmoothed).toBeCloseTo(0.5, 10);
    // k is clamped into [0, n]
    expect(wilsonInterval(99, 10).successes).toBe(10);
    expect(wilsonInterval(-3, 10).successes).toBe(0);
  });

  it("the small-sample flag flips exactly at n = 8", () => {
    expect(wilsonInterval(4, 7).insufficientSample).toBe(true);
    expect(wilsonInterval(4, 8).insufficientSample).toBe(false);
  });

  it("narrows interval width as sample size increases", () => {
    const w10 = wilsonInterval(5, 10);
    const w100 = wilsonInterval(50, 100);
    expect(w100.upper - w100.lower).toBeLessThan(w10.upper - w10.lower);
  });

  it("uses a custom Beta prior when the sample is empty", () => {
    const empty = wilsonInterval(0, 0, { betaAlpha: 2, betaBeta: 5 });
    expect(empty.total).toBe(0);
    expect(empty.betaSmoothed).toBeCloseTo(2 / 7, 10);
    expect(empty.insufficientSample).toBe(true);
  });

  it("treats a negative total as an empty sample", () => {
    const negative = wilsonInterval(4, -3);
    expect(negative.successes).toBe(0);
    expect(negative.total).toBe(0);
    expect(negative.proportion).toBe(0);
    expect(negative.lower).toBe(0);
    expect(negative.upper).toBe(0);
    expect(negative.betaSmoothed).toBe(0.5);
    expect(negative.insufficientSample).toBe(true);
  });

  it("clamps the Wilson interval endpoints for 0/1 and 1/1", () => {
    const zeroOfOne = wilsonInterval(0, 1);
    expect(zeroOfOne.lower).toBe(0);
    expect(zeroOfOne.upper).toBeCloseTo(0.7935, 3);

    const oneOfOne = wilsonInterval(1, 1);
    expect(oneOfOne.lower).toBeCloseTo(0.2065, 3);
    expect(oneOfOne.upper).toBe(1);
  });
});

describe("Planted signal recovery via computeOpponentTendencies", () => {
  const dataset = generateSyntheticDataset({ seed: 20261221, seriesCount: 180 });
  const sig = dataset.roster.plantedSignals;

  it("recovers signatureTeamId G1 champion priority and G1 engage -> G3-G5 scaling shift", () => {
    const report = computeOpponentTendencies(
      dataset.series,
      sig.signatureTeamId,
      dataset.roster.championsById
    );
    expect(report.gamesPlayed).toBeGreaterThan(60);
    expect(report.game1Count).toBeGreaterThanOrEqual(20);
    expect(report.lateGamesCount).toBeGreaterThanOrEqual(20);

    // G1 signature champion appears near the top of G1 picks
    const sigChampShift = report.championShiftG1VsLate.find(
      (entry) => sig.signatureG1ChampionId === entry.key
    );
    expect(sigChampShift).toBeDefined();
    expect(sigChampShift!.game1.proportion).toBeGreaterThan(0.35);
    expect(sigChampShift!.game1.insufficientSample).toBe(false);

    // Archetype shift: scaling increases in G3-G5 compared to G1
    const scalingShift = report.archetypeShiftG1VsLate.find(
      (e) => e.key === sig.signatureLateArchetype
    );
    const engageShift = report.archetypeShiftG1VsLate.find(
      (e) => e.key === sig.signatureG1Archetype
    );
    expect(scalingShift).toBeDefined();
    expect(engageShift).toBeDefined();
    expect(scalingShift!.delta).toBeGreaterThan(0.05);
    expect(engageShift!.delta).toBeLessThan(-0.05);
  });

  it("recovers r1BanTeamId frequent first-round ban target with high Wilson lower bound", () => {
    const report = computeOpponentTendencies(
      dataset.series,
      sig.r1BanTeamId,
      dataset.roster.championsById
    );
    const topBan = report.firstRoundBansMade[0];
    expect(topBan).toBeDefined();
    expect(topBan!.key).toBe(sig.r1BanTargetChampionId);
    expect(topBan!.estimate.insufficientSample).toBe(false);
    expect(topBan!.estimate.lower).toBeGreaterThan(0.5);
    expect(topBan!.evidenceSeriesIds.length).toBeGreaterThan(10);
  });
});
