import { computeDraftEdge } from "./draftEdge.ts";
import { DEFAULT_DRAFT_ORDER } from "./fearless.ts";
import type { Champion, HistoricalSeries, SeriesState, Team } from "./types.ts";

/** Mean squared error between predicted probabilities (or an index in 0..1) and 0/1 outcomes. Lower is better; 0.25 = always saying 0.5. */
export function brierScore(predictions: readonly number[], outcomes: readonly (0 | 1)[]): number {
  if (predictions.length !== outcomes.length) throw new Error("predictions and outcomes must have the same length");
  if (predictions.length === 0) return Number.NaN;
  let sum = 0;
  for (let i = 0; i < predictions.length; i++) sum += (predictions[i]! - outcomes[i]!) ** 2;
  return sum / predictions.length;
}

/** Mean negative log-likelihood; predictions are clipped to [1e-9, 1 - 1e-9]. */
export function logLoss(predictions: readonly number[], outcomes: readonly (0 | 1)[]): number {
  if (predictions.length !== outcomes.length) throw new Error("predictions and outcomes must have the same length");
  if (predictions.length === 0) return Number.NaN;
  let sum = 0;
  for (let i = 0; i < predictions.length; i++) {
    const p = Math.min(1 - 1e-9, Math.max(1e-9, predictions[i]!));
    sum += outcomes[i]! === 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return sum / predictions.length;
}

export interface ReliabilityBin {
  readonly lower: number;
  readonly upper: number;
  readonly n: number;
  readonly meanPrediction: number;
  readonly observedBlueWinRate: number;
}

/**
 * Reliability table: for each of `bins` equal-width bins over [0, 1], how many predictions fell in it, their mean and the observed blue win rate.
 * Throws on malformed input instead of silently producing a misleading table: different lengths, `bins` that is not a positive integer,
 * a prediction that is not a finite number in [0, 1], or an outcome that is not exactly 0 or 1. Empty input is valid (all bins empty).
 */
export function reliabilityBins(predictions: readonly number[], outcomes: readonly (0 | 1)[], bins = 5): ReliabilityBin[] {
  if (predictions.length !== outcomes.length) throw new Error("predictions and outcomes must have the same length");
  if (!Number.isInteger(bins) || bins <= 0) throw new RangeError(`bins must be a positive integer (got ${String(bins)})`);
  for (let i = 0; i < predictions.length; i++) {
    const p = predictions[i]!;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) throw new RangeError(`prediction at index ${i} must be a finite number in [0, 1] (got ${String(p)})`);
    const o = outcomes[i];
    if (o !== 0 && o !== 1) throw new RangeError(`outcome at index ${i} must be 0 or 1 (got ${String(o)})`);
  }
  const out: ReliabilityBin[] = [];
  for (let b = 0; b < bins; b++) {
    const lower = b / bins;
    const upper = (b + 1) / bins;
    let n = 0;
    let sp = 0;
    let so = 0;
    predictions.forEach((p, i) => {
      if (p >= lower && (p < upper || (b === bins - 1 && p <= upper))) {
        n++;
        sp += p;
        so += outcomes[i]!;
      }
    });
    out.push({ lower, upper, n, meanPrediction: n ? sp / n : Number.NaN, observedBlueWinRate: n ? so / n : Number.NaN });
  }
  return out;
}

export interface EdgeScoreSet {
  readonly games: number;
  readonly blueWinRate: number;
  /** Brier score of the Draft Edge index. */
  readonly brierEdge: number;
  /** Brier score of always predicting 0.5 (= 0.25 by construction). */
  readonly brierConstantHalf: number;
  /** Brier score of always predicting the blue win rate of this very set (an in-sample, optimistic baseline). */
  readonly brierBaseRate: number;
  readonly logLossEdge: number;
  readonly logLossConstantHalf: number;
  readonly reliability: readonly ReliabilityBin[];
}

export interface EdgeEvaluation {
  /** Series with index % holdoutModulo === holdoutModulo - 1 are the holdout. The weights are NOT fitted on either part. */
  readonly holdoutModulo: number;
  readonly all: EdgeScoreSet;
  readonly holdout: EdgeScoreSet;
  /** Brier skill vs the constant-0.5 baseline: 1 - brierEdge / 0.25. Positive = better than saying 0.5. */
  readonly skillVsHalfAll: number;
  readonly skillVsHalfHoldout: number;
}

function scoreSet(preds: number[], outs: (0 | 1)[]): EdgeScoreSet {
  const blueWinRate = outs.length ? outs.reduce<number>((a, b) => a + b, 0) / outs.length : Number.NaN;
  return {
    games: outs.length,
    blueWinRate,
    brierEdge: brierScore(preds, outs),
    brierConstantHalf: brierScore(preds.map(() => 0.5), outs),
    brierBaseRate: brierScore(preds.map(() => blueWinRate), outs),
    logLossEdge: logLoss(preds, outs),
    logLossConstantHalf: logLoss(preds.map(() => 0.5), outs),
    reliability: reliabilityBins(preds, outs),
  };
}

/**
 * Scores the Draft Edge index on completed historical games (full 20-slot drafts with a winner) against the real
 * outcome of each game. Pure and deterministic: no randomness, no clock. Scouting is not used.
 */
export function evaluateDraftEdge(
  series: readonly HistoricalSeries[],
  teamsById: ReadonlyMap<string, Team>,
  championsById: ReadonlyMap<string, Champion>,
  holdoutModulo = 4
): EdgeEvaluation {
  const allP: number[] = [];
  const allO: (0 | 1)[] = [];
  const holdP: number[] = [];
  const holdO: (0 | 1)[] = [];
  series.forEach((s, si) => {
    s.games.forEach((g, gi) => {
      if (!g.winnerSide || g.actions.length < DEFAULT_DRAFT_ORDER.length) return;
      const blue = teamsById.get(g.blueTeamId);
      const red = teamsById.get(g.redTeamId);
      if (!blue || !red) return;
      const state: SeriesState = {
        seriesId: s.seriesId,
        patch: s.patch,
        config: { format: s.format, fearlessMode: s.fearlessMode, draftOrder: DEFAULT_DRAFT_ORDER },
        games: s.games.slice(0, gi + 1),
        currentGameIndex: gi,
        history: [],
        future: [],
      };
      const edge = computeDraftEdge(state, blue, red, championsById);
      const outcome: 0 | 1 = g.winnerSide === "blue" ? 1 : 0;
      allP.push(edge.blueEdgeIndex);
      allO.push(outcome);
      if (si % holdoutModulo === holdoutModulo - 1) {
        holdP.push(edge.blueEdgeIndex);
        holdO.push(outcome);
      }
    });
  });
  const all = scoreSet(allP, allO);
  const holdout = scoreSet(holdP, holdO);
  return {
    holdoutModulo,
    all,
    holdout,
    skillVsHalfAll: 1 - all.brierEdge / all.brierConstantHalf,
    skillVsHalfHoldout: 1 - holdout.brierEdge / holdout.brierConstantHalf,
  };
}
