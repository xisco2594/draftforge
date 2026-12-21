import { computePoolPressure } from "./poolPressure.ts";
import type { OpponentTendenciesReport } from "./stats.ts";
import { ROLES, type Champion, type Player, type Role, type SeriesState, type Team } from "./types.ts";

/**
 * Draft Edge is a HEURISTIC COMPOSITE INDEX, not a calibrated win probability.
 * The weights below are hand-set; they were not fitted to match outcomes and no calibration is claimed.
 * See docs/DRAFT_EDGE_METHODOLOGY.md and `npm run eval:edge` (Brier score against the constant 0.5 baseline).
 */
export const EDGE_INDEX_LABEL = "Heuristic edge index (not a win probability)";
export const EDGE_INDEX_DISCLAIMER =
  "Heuristic composite index on synthetic data: weights are hand-set, not fitted or calibrated, so it is not a win probability and has not been validated on real matches.";
/** Comfort assumed for a (player, champion) pair that has no record in the player's pool. */
export const UNKNOWN_COMFORT_PRIOR = 0.35;
/** Comfort average used for a side that has not picked anything yet. */
export const NO_PICKS_COMFORT = 0.5;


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
  /** Logistic squash of the logit for the blue side, in (0, 1). A heuristic index, NOT a calibrated probability. */
  readonly blueEdgeIndex: number;
  /** 1 - blueEdgeIndex. */
  readonly redEdgeIndex: number;
  readonly logit: number;
  readonly factors: readonly DraftEdgeFactor[];
  /** Always false: the index has not been calibrated against outcomes. */
  readonly calibrated: false;
  readonly label: string;
  readonly disclaimer: string;
  /** How each side's picks were matched to its players (drives the comfort factor). */
  readonly comfort: { readonly blue: TeamComfort; readonly red: TeamComfort };
}

/** Formats an edge index (0..1) as "58.3 / 100" - deliberately not a percentage of winning. */
export function formatEdgeIndex(index: number, digits = 1): string {
  return `${(index * 100).toFixed(digits)} / 100`;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export interface PickInput {
  readonly championId: string;
  /** Role the champion is played in. When present, only the player of that role can be matched to the pick. */
  readonly role?: Role | undefined;
}

export interface ComfortAssignment {
  readonly championId: string;
  readonly playerId: string | null;
  readonly role: Role | null;
  readonly comfort: number;
  /** True when the comfort comes from the player's pool; false when UNKNOWN_COMFORT_PRIOR was used. */
  readonly known: boolean;
}

export interface TeamComfort {
  readonly average: number;
  readonly assignments: readonly ComfortAssignment[];
  readonly unknownCount: number;
}

interface Candidate {
  readonly score: number;
  readonly known: number;
  readonly roleMatches: number;
  readonly choice: readonly number[];
}

/** Candidate order: most picks matched to a recorded pool entry, then highest total comfort, then most role matches. */
function better(a: Candidate, b: Candidate): boolean {
  if (a.known !== b.known) return a.known > b.known;
  if (Math.abs(a.score - b.score) > 1e-12) return a.score > b.score;
  return a.roleMatches > b.roleMatches;
}

/**
 * Matches the picks of a side to its five players one-to-one (each player justifies at most one pick). The match
 * first uses as many recorded pool entries as possible, then maximizes total comfort. A pick that carries a role can only go to the player of that role; a pick that cannot
 * be matched (its role player is already used) gets UNKNOWN_COMFORT_PRIOR and is flagged unknown. A recorded low
 * comfort stays low: there is no floor. Without picks the average is NO_PICKS_COMFORT. Deterministic: ties resolve
 * to the lowest player slot.
 */
export function computeTeamComfort(team: Team, picks: readonly PickInput[]): TeamComfort {
  if (picks.length === 0) return { average: NO_PICKS_COMFORT, assignments: [], unknownCount: 0 };
  const players: readonly Player[] = ROLES.map((r) => team.players[r]);
  const comfortOf = (p: Player, championId: string): number | undefined =>
    p.pool.find((e) => e.championId === championId)?.comfort;

  const memo = new Map<string, Candidate>();
  const solve = (i: number, mask: number): Candidate => {
    if (i >= picks.length) return { score: 0, known: 0, roleMatches: 0, choice: [] };
    const key = `${i}:${mask}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const pick = picks[i]!;
    // Option: leave the pick unmatched (prior comfort, unknown).
    const rest0 = solve(i + 1, mask);
    let best: Candidate = {
      score: UNKNOWN_COMFORT_PRIOR + rest0.score,
      known: rest0.known,
      roleMatches: rest0.roleMatches,
      choice: [-1, ...rest0.choice],
    };
    for (let p = 0; p < players.length; p++) {
      if (mask & (1 << p)) continue;
      const player = players[p]!;
      if (pick.role !== undefined && player.role !== pick.role) continue;
      const c = comfortOf(player, pick.championId);
      const rest = solve(i + 1, mask | (1 << p));
      const cand: Candidate = {
        score: (c ?? UNKNOWN_COMFORT_PRIOR) + rest.score,
        known: (c === undefined ? 0 : 1) + rest.known,
        roleMatches: (pick.role !== undefined && player.role === pick.role ? 1 : 0) + rest.roleMatches,
        choice: [p, ...rest.choice],
      };
      if (better(cand, best)) best = cand;
    }
    memo.set(key, best);
    return best;
  };

  const best = solve(0, 0);
  const assignments: ComfortAssignment[] = picks.map((pick, i) => {
    const p = best.choice[i] ?? -1;
    const player = p >= 0 ? players[p]! : undefined;
    const c = player ? comfortOf(player, pick.championId) : undefined;
    return {
      championId: pick.championId,
      playerId: player?.id ?? null,
      role: player?.role ?? null,
      comfort: c ?? UNKNOWN_COMFORT_PRIOR,
      known: c !== undefined,
    };
  });
  const sum = assignments.reduce((acc, a) => acc + a.comfort, 0);
  return { average: sum / assignments.length, assignments, unknownCount: assignments.filter((a) => !a.known).length };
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
  const picksOf = (side: "blue" | "red"): PickInput[] =>
    game
      ? game.actions
          .filter((a) => a.side === side && a.action === "pick")
          .map((a) => ({ championId: a.championId, role: a.role }))
      : [];
  const bluePickInputs = picksOf("blue");
  const redPickInputs = picksOf("red");
  const bluePicks = bluePickInputs.map((p) => p.championId);
  const redPicks = redPickInputs.map((p) => p.championId);

  const blueComfort = computeTeamComfort(blueTeam, bluePickInputs);
  const redComfort = computeTeamComfort(redTeam, redPickInputs);
  const comfortDelta = blueComfort.average - redComfort.average;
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
      explanation:
        "Average comfort of the best one-to-one match between picks and players (a player counts for one pick; picks with a role go to that role's player; unmatched picks use a neutral prior of 0.35), blue minus red.",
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
      explanation: "Constant side offset of the heuristic index (hand-set, not estimated from data).",
      rawDelta: 1,
      weight: weights.bias,
      contribution: weights.bias,
    },
  ];

  const logit = factors.reduce((acc, f) => acc + f.contribution, 0);
  const blueEdgeIndex = sigmoid(logit);

  return {
    blueEdgeIndex,
    redEdgeIndex: 1 - blueEdgeIndex,
    logit,
    factors,
    calibrated: false,
    label: EDGE_INDEX_LABEL,
    disclaimer: EDGE_INDEX_DISCLAIMER,
    comfort: { blue: blueComfort, red: redComfort },
  };
}
