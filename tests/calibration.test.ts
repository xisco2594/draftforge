import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { brierScore, evaluateDraftEdge, logLoss, reliabilityBins } from "../src/engine/calibration.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

describe("brierScore / logLoss", () => {
  it("matches hand-computed values", () => {
    expect(brierScore([0.5, 0.5], [1, 0])).toBeCloseTo(0.25, 12);
    expect(brierScore([1, 0], [1, 0])).toBe(0);
    expect(brierScore([0, 1], [1, 0])).toBe(1);
    expect(brierScore([0.8, 0.3], [1, 0])).toBeCloseTo((0.04 + 0.09) / 2, 12);
    expect(logLoss([0.5, 0.5], [1, 0])).toBeCloseTo(Math.log(2), 12);
    expect(Number.isFinite(logLoss([0, 1], [1, 0]))).toBe(true);
  });

  it("rejects mismatched lengths and returns NaN on empty input", () => {
    expect(() => brierScore([0.5], [])).toThrow();
    expect(() => logLoss([0.5], [])).toThrow();
    expect(Number.isNaN(brierScore([], []))).toBe(true);
  });

  it("property: Brier is in [0, 1] and the constant 0.5 forecast always scores exactly 0.25", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom<0 | 1>(0, 1)), { minLength: 1, maxLength: 50 }), (rows) => {
        const p = rows.map((r) => r[0]);
        const o = rows.map((r) => r[1]);
        const b = brierScore(p, o);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
        expect(brierScore(p.map(() => 0.5), o)).toBeCloseTo(0.25, 12);
      })
    );
  });

  it("reliability bins partition every prediction exactly once", () => {
    const preds = [0, 0.1, 0.2, 0.5, 0.79, 0.8, 0.99, 1];
    const outs: (0 | 1)[] = [0, 0, 1, 1, 0, 1, 1, 1];
    const bins = reliabilityBins(preds, outs, 5);
    expect(bins.reduce((a, b) => a + b.n, 0)).toBe(preds.length);
  });
});

describe("reliabilityBins rejects malformed input (same fail-loud convention as the other scores)", () => {
  it("throws on different lengths", () => {
    expect(() => reliabilityBins([0.5, 0.6], [1])).toThrow(/same length/);
    expect(() => reliabilityBins([0.5], [])).toThrow(/same length/);
  });

  it("throws unless bins is a positive integer", () => {
    for (const bins of [0, -1, -5, 2.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => reliabilityBins([0.5], [1], bins), String(bins)).toThrow(/bins must be a positive integer/);
    }
    expect(reliabilityBins([0.5], [1], 1)).toHaveLength(1);
    expect(reliabilityBins([0.5], [1], 10)).toHaveLength(10);
  });

  it("throws on predictions that are NaN, infinite or outside [0, 1]", () => {
    for (const p of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.01, 1.01, 50]) {
      expect(() => reliabilityBins([0.5, p], [1, 0]), String(p)).toThrow(/prediction at index 1/);
    }
  });

  it("throws on outcomes that are not exactly 0 or 1", () => {
    for (const o of [2, -1, 0.5, Number.NaN]) {
      expect(() => reliabilityBins([0.5, 0.4], [1, o as 0 | 1]), String(o)).toThrow(/outcome at index 1/);
    }
  });

  it("still accepts the closed boundaries 0 and 1, and empty input", () => {
    const bins = reliabilityBins([0, 1], [0, 1], 4);
    expect(bins.map((b) => b.n)).toEqual([1, 0, 0, 1]);
    const empty = reliabilityBins([], []);
    expect(empty).toHaveLength(5);
    expect(empty.every((b) => b.n === 0 && Number.isNaN(b.meanPrediction))).toBe(true);
  });
});

describe("evaluateDraftEdge on the synthetic pack (reproducible, no calibration claimed)", () => {
  const dataset = generateSyntheticDataset({ seed: 20261221, seriesCount: 120 });
  const run = () => evaluateDraftEdge(dataset.series, dataset.roster.teamsById, dataset.roster.championsById);

  it("is deterministic and scores every completed game", () => {
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    const completed = dataset.series.reduce((n, s) => n + s.games.filter((g) => g.winnerSide).length, 0);
    expect(a.all.games).toBe(completed);
    expect(a.holdout.games).toBeGreaterThan(0);
    expect(a.holdout.games).toBeLessThan(a.all.games);
    expect(a.all.brierConstantHalf).toBeCloseTo(0.25, 12);
  });

  it("produces finite scores, and the index is only scored, never presented as calibrated", () => {
    const e = run();
    for (const v of [e.all.brierEdge, e.all.logLossEdge, e.holdout.brierEdge, e.skillVsHalfAll, e.skillVsHalfHoldout]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    // The synthetic winners are drawn independently of the draft quality, so no skill is expected or claimed.
    expect(e.skillVsHalfAll).toBeLessThan(0.05);
  });
});
