import { computePoolPressure } from "./poolPressure.ts";
import type { OpponentTendenciesReport } from "./stats.ts";
import type { Champion, SeriesState, Team } from "./types.ts";

export interface DraftEdgeWeights {
  readonly comfort: number;
  readonly opponentTendency: number;
  readonly metaStrength: number;
  readonly archetypeSynergy: number;
  readonly poolPressureAdvantage: number;
  readonly bias: number;
}

export const DEFAULT_DRAFT_EDGE_WEIGHTS: DraftEdgeWeights = {
  comfort: 1.4,
  opponentTendency: 1.2,
  metaStrength: 0.6,
  archetypeSynergy: 0.8,
  poolPressureAdvantage: 0.7,
  bias: 0.05,
};

export type DraftEdgeFactorKey =
  | "playerComfort"
  | "opponentTendency"
  | "archetypeSynergy"
  | "poolPressure"
  | "patchMeta"
  | "sideBaseline";

/** Optional scouting reports (historical tendencies) of each side's team. */
export interface DraftEdgeScouting {
  readonly blue?: OpponentTendenciesReport;
  readonly red?: OpponentTendenciesReport;
}

export interface DraftEdgeFactor {
  readonly key: DraftEdgeFactorKey;
  readonly name: string;
  /** Plain-language description of what the factor measures (shown in the UI). */
  readonly explanation: string;
  /** Contribution to the blue-side logit divided by its weight (blue minus red). */
  readonly rawDelta: number;
  readonly weight: number;
  readonly contribution: number;
}

export interface DraftEdgeResult {
  readonly blueWinProbability: number;
  readonly redWinProbability: number;
  readonly logit: number;
  readonly factors: readonly DraftEdgeFactor[];
  readonly disclaimer: string;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function averageComfort(team: Team, pickedIds: readonly string[]): number {
  if (pickedIds.length === 0) return 0.5;
  let sum = 0;
  for (const id of pickedIds) {
    let best = 0.35;
    for (const player of Object.values(team.players)) {
      const found = player.pool.find((p) => p.championId === id);
      if (found && found.comfort > best) best = found.comfort;
    }
    sum += best;
  }
  return sum / pickedIds.length;
}

function averageMeta(
  pickedIds: readonly string[],
  championsById: ReadonlyMap<string, Champion>,
  patch: SeriesState["patch"]
): number {
  if (pickedIds.length === 0) return 0.5;
  let sum = 0;
  for (const id of pickedIds) {
    const tier = championsById.get(id)?.metaTier[patch] ?? 3;
    sum += (tier - 1) / 4;
  }
  return sum / pickedIds.length;
}

function archetypeSynergyScore(
  pickedIds: readonly string[],
  championsById: ReadonlyMap<string, Champion>
): number {
  if (pickedIds.length < 2) return 0.5;
  const counts = new Map<string, number>();
  for (const id of pickedIds) {
    const champ = championsById.get(id);
    if (!champ) continue;
    for (const arch of champ.archetypes) {
      counts.set(arch, (counts.get(arch) ?? 0) + 1);
    }
  }
  const maxOverlap = Math.max(0, ...counts.values());
  return Math.min(1, maxOverlap / pickedIds.length);
}

/**
 * How closely the picks match the team's own scouted habits: mean historical pick rate (0..1)
 * of the picked champions. Returns 0 when there is no scouting report or no picks.
 */
export function habitScore(
  report: OpponentTendenciesReport | undefined,
  pickedIds: readonly string[]
): number {
  if (!report || report.gamesPlayed === 0 || pickedIds.length === 0) return 0;
  const rates = new Map(report.championPicks.map((t) => [t.key, t.estimate.proportion] as const));
  let sum = 0;
  for (const id of pickedIds) sum += rates.get(id) ?? 0;
  return sum / pickedIds.length;
}

export function computeDraftEdge(
  state: SeriesState,
  blueTeam: Team,
  redTeam: Team,
  championsById: ReadonlyMap<string, Champion>,
  weights: DraftEdgeWeights = DEFAULT_DRAFT_EDGE_WEIGHTS,
  scouting: DraftEdgeScouting = {}
): DraftEdgeResult {
  const game = state.games[state.currentGameIndex];
  const bluePicks = game
    ? game.actions.filter((a) => a.side === "blue" && a.action === "pick").map((a) => a.championId)
    : [];
  const redPicks = game
    ? game.actions.filter((a) => a.side === "red" && a.action === "pick").map((a) => a.championId)
    : [];

  const comfortDelta = averageComfort(blueTeam, bluePicks) - averageComfort(redTeam, redPicks);
  const metaDelta =
    averageMeta(bluePicks, championsById, state.patch) -
    averageMeta(redPicks, championsById, state.patch);
  const synergyDelta =
    archetypeSynergyScore(bluePicks, championsById) -
    archetypeSynergyScore(redPicks, championsById);

  const bluePressure = computePoolPressure(blueTeam, state, "blue");
  const redPressure = computePoolPressure(redTeam, state, "red");
  const avgBurn = (report: ReturnType<typeof computePoolPressure>) =>
    Object.values(report.byRole).reduce((acc, r) => acc + r.burnRatio, 0) / 5;
  const poolPressureDelta = avgBurn(redPressure) - avgBurn(bluePressure);

  // Opponent tendency: a side drafting its scouted habits is predictable and easier to prepare against.
  const tendencyDelta = habitScore(scouting.red, redPicks) - habitScore(scouting.blue, bluePicks);

  const factors: DraftEdgeFactor[] = [
    {
      key: "playerComfort",
      name: "Player comfort",
      explanation: "Average best-player comfort on the champions picked so far (blue minus red).",
      rawDelta: comfortDelta,
      weight: weights.comfort,
      contribution: comfortDelta * weights.comfort,
    },
    {
      key: "opponentTendency",
      name: "Opponent tendency",
      explanation:
        "Scouting edge: how closely each side's picks follow its own historical pick habits (red habit minus blue habit). A predictable draft is easier to prepare against.",
      rawDelta: tendencyDelta,
      weight: weights.opponentTendency,
      contribution: tendencyDelta * weights.opponentTendency,
    },
    {
      key: "archetypeSynergy",
      name: "Archetype synergy",
      explanation: "Archetype tag overlap inside each draft (blue minus red).",
      rawDelta: synergyDelta,
      weight: weights.archetypeSynergy,
      contribution: synergyDelta * weights.archetypeSynergy,
    },
    {
      key: "poolPressure",
      name: "Pool pressure",
      explanation: "Remaining Fearless comfort-pool reserve: red burn ratio minus blue burn ratio.",
      rawDelta: poolPressureDelta,
      weight: weights.poolPressureAdvantage,
      contribution: poolPressureDelta * weights.poolPressureAdvantage,
    },
    {
      key: "patchMeta",
      name: "Patch meta tier",
      explanation: "Average patch meta tier of the picks (blue minus red).",
      rawDelta: metaDelta,
      weight: weights.metaStrength,
      contribution: metaDelta * weights.metaStrength,
    },
    {
      key: "sideBaseline",
      name: "Blue-side baseline",
      explanation: "Constant side offset of the illustrative model.",
      rawDelta: 1,
      weight: weights.bias,
      contribution: weights.bias,
    },
  ];

  const logit = factors.reduce((acc, f) => acc + f.contribution, 0);
  const blueWinProbability = sigmoid(logit);

  return {
    blueWinProbability,
    redWinProbability: 1 - blueWinProbability,
    logit,
    factors,
    disclaimer: "Illustrative model on synthetic data; not validated on real matches.",
  };
}
