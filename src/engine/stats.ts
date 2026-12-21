import type {
  Archetype,
  Champion,
  HistoricalSeries,
  WilsonEstimate,
} from "./types.ts";

/** Default 95% confidence two-sided z-score. */
export const DEFAULT_Z_95 = 1.959963984540054;
export const DEFAULT_MIN_SAMPLE = 8;

export interface WilsonOptions {
  readonly z?: number;
  readonly minSample?: number;
  readonly betaAlpha?: number;
  readonly betaBeta?: number;
}

/**
 * Computes the Wilson score confidence interval (95% default) plus Beta(1,1) smoothed proportion
 * and an explicit small-sample warning flag when total < minSample.
 */
export function wilsonInterval(
  successes: number,
  total: number,
  options: WilsonOptions = {}
): WilsonEstimate {
  const z = options.z ?? DEFAULT_Z_95;
  const minSample = options.minSample ?? DEFAULT_MIN_SAMPLE;
  const alpha = options.betaAlpha ?? 1;
  const beta = options.betaBeta ?? 1;

  if (total <= 0) {
    return {
      successes: 0,
      total: 0,
      proportion: 0,
      lower: 0,
      upper: 0,
      betaSmoothed: alpha / (alpha + beta),
      insufficientSample: true,
    };
  }

  const k = Math.max(0, Math.min(successes, total));
  const p = k / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;

  return {
    successes: k,
    total,
    proportion: p,
    lower: Math.max(0, center - margin),
    upper: Math.min(1, center + margin),
    betaSmoothed: (k + alpha) / (total + alpha + beta),
    insufficientSample: total < minSample,
  };
}

export interface RankedTendency {
  readonly key: string;
  readonly estimate: WilsonEstimate;
  readonly evidenceSeriesIds: readonly string[];
}

export interface FearlessShiftEntry {
  readonly key: string;
  readonly game1: WilsonEstimate;
  readonly lateGames: WilsonEstimate;
  readonly delta: number;
  readonly insufficientSample: boolean;
}

export interface OpponentTendenciesReport {
  readonly teamId: string;
  readonly seriesPlayed: number;
  readonly gamesPlayed: number;
  readonly game1Count: number;
  readonly lateGamesCount: number;
  readonly championPicks: readonly RankedTendency[];
  readonly firstRoundBansMade: readonly RankedTendency[];
  readonly archetypePicks: readonly RankedTendency[];
  readonly archetypeShiftG1VsLate: readonly FearlessShiftEntry[];
  readonly championShiftG1VsLate: readonly FearlessShiftEntry[];
}

export function computeOpponentTendencies(
  seriesList: readonly HistoricalSeries[],
  teamId: string,
  championsById: ReadonlyMap<string, Champion>,
  options: WilsonOptions = {}
): OpponentTendenciesReport {
  const seriesSet = new Set<string>();
  let gamesPlayed = 0;
  let game1Count = 0;
  let lateGamesCount = 0;

  const champPickCounts = new Map<string, number>();
  const champPickEvidence = new Map<string, Set<string>>();

  const r1BanCounts = new Map<string, number>();
  const r1BanEvidence = new Map<string, Set<string>>();

  const archGameCounts = new Map<Archetype, number>();
  const archEvidence = new Map<Archetype, Set<string>>();

  const g1ChampCounts = new Map<string, number>();
  const lateChampCounts = new Map<string, number>();

  const g1ArchCounts = new Map<Archetype, number>();
  const lateArchCounts = new Map<Archetype, number>();

  const addEvidence = (map: Map<string, Set<string>>, key: string, seriesId: string) => {
    let s = map.get(key);
    if (!s) {
      s = new Set<string>();
      map.set(key, s);
    }
    s.add(seriesId);
  };

  for (const series of seriesList) {
    for (const game of series.games) {
      const teamSide =
        game.blueTeamId === teamId
          ? "blue"
          : game.redTeamId === teamId
            ? "red"
            : null;
      if (!teamSide) continue;

      seriesSet.add(series.seriesId);
      gamesPlayed++;
      const isG1 = game.gameNumber === 1;
      const isLate = game.gameNumber >= 3;
      if (isG1) game1Count++;
      if (isLate) lateGamesCount++;

      const gameArchetypes = new Set<Archetype>();

      for (const act of game.actions) {
        if (act.side !== teamSide) continue;

        if (act.action === "pick") {
          champPickCounts.set(act.championId, (champPickCounts.get(act.championId) ?? 0) + 1);
          addEvidence(champPickEvidence, act.championId, series.seriesId);
          if (isG1) {
            g1ChampCounts.set(act.championId, (g1ChampCounts.get(act.championId) ?? 0) + 1);
          }
          if (isLate) {
            lateChampCounts.set(act.championId, (lateChampCounts.get(act.championId) ?? 0) + 1);
          }
          const champ = championsById.get(act.championId);
          if (champ) {
            for (const arch of champ.archetypes) {
              gameArchetypes.add(arch);
            }
          }
        } else if (act.action === "ban" && act.order <= 6) {
          r1BanCounts.set(act.championId, (r1BanCounts.get(act.championId) ?? 0) + 1);
          addEvidence(r1BanEvidence, act.championId, series.seriesId);
        }
      }

      for (const arch of gameArchetypes) {
        archGameCounts.set(arch, (archGameCounts.get(arch) ?? 0) + 1);
        let ev = archEvidence.get(arch);
        if (!ev) {
          ev = new Set<string>();
          archEvidence.set(arch, ev);
        }
        ev.add(series.seriesId);
        if (isG1) g1ArchCounts.set(arch, (g1ArchCounts.get(arch) ?? 0) + 1);
        if (isLate) lateArchCounts.set(arch, (lateArchCounts.get(arch) ?? 0) + 1);
      }
    }
  }

  const toRanked = (
    counts: Map<string, number>,
    evidence: Map<string, Set<string>>,
    total: number
  ): RankedTendency[] =>
    [...counts.entries()]
      .map(([key, count]) => ({
        key,
        estimate: wilsonInterval(count, total, options),
        evidenceSeriesIds: [...(evidence.get(key) ?? [])].sort(),
      }))
      .sort((a, b) => b.estimate.proportion - a.estimate.proportion || a.key.localeCompare(b.key));

  const championPicks = toRanked(champPickCounts, champPickEvidence, gamesPlayed);
  const firstRoundBansMade = toRanked(r1BanCounts, r1BanEvidence, gamesPlayed);
  const archetypePicks = toRanked(
    archGameCounts as Map<string, number>,
    archEvidence as Map<string, Set<string>>,
    gamesPlayed
  );

  const buildShifts = (
    g1Map: Map<string, number>,
    lateMap: Map<string, number>
  ): FearlessShiftEntry[] => {
    const keys = new Set<string>([...g1Map.keys(), ...lateMap.keys()]);
    return [...keys]
      .map((key) => {
        const g1Est = wilsonInterval(g1Map.get(key) ?? 0, game1Count, options);
        const lateEst = wilsonInterval(lateMap.get(key) ?? 0, lateGamesCount, options);
        return {
          key,
          game1: g1Est,
          lateGames: lateEst,
          delta: lateEst.proportion - g1Est.proportion,
          insufficientSample: g1Est.insufficientSample || lateEst.insufficientSample,
        };
      })
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.key.localeCompare(b.key));
  };

  return {
    teamId,
    seriesPlayed: seriesSet.size,
    gamesPlayed,
    game1Count,
    lateGamesCount,
    championPicks,
    firstRoundBansMade,
    archetypePicks,
    archetypeShiftG1VsLate: buildShifts(
      g1ArchCounts as Map<string, number>,
      lateArchCounts as Map<string, number>
    ),
    championShiftG1VsLate: buildShifts(g1ChampCounts, lateChampCounts),
  };
}
