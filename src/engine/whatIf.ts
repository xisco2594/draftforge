import { maxGamesForFormat } from "./fearless.ts";
import { wilsonInterval, type WilsonOptions } from "./stats.ts";
import {
  ROLES,
  type Champion,
  type FearlessMode,
  type HistoricalSeries,
  type Role,
  type SeriesFormat,
  type Team,
  type WilsonEstimate,
} from "./types.ts";

export interface WhatIfBanG1Input {
  readonly targetTeam: Team;
  readonly opponentSeries: readonly HistoricalSeries[];
  readonly championIdToBan: string;
  readonly championsById: ReadonlyMap<string, Champion>;
  readonly format?: SeriesFormat;
  readonly fearlessMode?: FearlessMode;
  readonly comfortThreshold?: number;
  readonly wilsonOptions?: WilsonOptions;
}

export interface GamePoolProjection {
  readonly gameNumber: number;
  readonly baselineRemaining: number;
  readonly withBanG1Remaining: number;
  readonly delta: number;
}

export interface RoleImpactProjection {
  readonly role: Role;
  readonly playerHandle: string;
  readonly comfortOnBannedChamp: number;
  readonly totalViable: number;
  readonly trajectory: readonly GamePoolProjection[];
  readonly acceleratesCollapse: boolean;
}

export interface PivotCandidate {
  readonly championId: string;
  readonly estimate: WilsonEstimate;
  readonly evidenceSeriesIds: readonly string[];
}

/** Minimum number of historical G1-G2 games (banned-in-G1 branch) before any historical recommendation is shown. */
export const WHATIF_MIN_SAMPLE = 8;
export const INSUFFICIENT_SAMPLE_LABEL = "insufficient sample";

export interface WhatIfBanG1Result {
  readonly targetTeamId: string;
  readonly championIdBanned: string;
  /** n of the "banned in G1" branch (target team G1-G2 games). */
  readonly sampleSize: number;
  readonly minSample: number;
  /** "insufficient sample" when n < minSample, otherwise "evidence available". */
  readonly verdict: typeof INSUFFICIENT_SAMPLE_LABEL | "evidence available";
  /** Historical recommendation. Always null when the sample is insufficient. */
  readonly recommendation: string | null;
  readonly format: SeriesFormat;
  readonly fearlessMode: FearlessMode;
  readonly affectedRoles: readonly RoleImpactProjection[];
  readonly historical: {
    readonly seriesWithBanInG1: number;
    readonly seriesWithoutBanInG1: number;
    readonly targetWinRateWhenBannedG1: WilsonEstimate;
    readonly targetWinRateWhenNotBannedG1: WilsonEstimate;
    readonly winRateDelta: number;
    readonly g1G2PivotPicks: readonly PivotCandidate[];
  };
  readonly counterSuggestions: readonly string[];
  readonly disclaimer: string;
}

/**
 * Simulates "What if I ban champion X in Game 1?" against targetTeam.
 * Combines deterministic Fearless pool trajectory modeling (G1..G3/G5)
 * with conditional historical frequencies (Wilson 95% CI + n).
 */
export function simulateWhatIfBanG1(input: WhatIfBanG1Input): WhatIfBanG1Result {
  const format = input.format ?? "bo5";
  const fearlessMode = input.fearlessMode ?? "shared";
  const comfortThreshold = input.comfortThreshold ?? 0.65;
  const maxGames = maxGamesForFormat(format);
  const { targetTeam, championIdToBan, opponentSeries } = input;

  const affectedRoles: RoleImpactProjection[] = [];
  for (const role of ROLES) {
    const player = targetTeam.players[role];
    const comfortEntry = player.pool.find((e) => e.championId === championIdToBan);
    const comfortOnBanned = comfortEntry?.comfort ?? 0;
    const viable = player.pool.filter((e) => e.comfort >= comfortThreshold);
    const totalViable = viable.length;
    const hasViableBanned = comfortOnBanned >= comfortThreshold;

    const trajectory: GamePoolProjection[] = [];
    let acceleratesCollapse = false;

    for (let g = 1; g <= maxGames; g++) {
      const priorBurns = fearlessMode === "off" ? 0 : g - 1;
      const baselineRemaining = Math.max(0, totalViable - priorBurns);
      const banPenalty = hasViableBanned && g === 1 ? 1 : 0;
      const withBanG1Remaining = Math.max(0, baselineRemaining - banPenalty);
      const delta = withBanG1Remaining - baselineRemaining;

      if (hasViableBanned && withBanG1Remaining <= 2 && withBanG1Remaining < baselineRemaining) {
        acceleratesCollapse = true;
      }

      trajectory.push({
        gameNumber: g,
        baselineRemaining,
        withBanG1Remaining,
        delta,
      });
    }

    if (hasViableBanned) {
      affectedRoles.push({
        role,
        playerHandle: player.handle,
        comfortOnBannedChamp: comfortOnBanned,
        totalViable,
        trajectory,
        acceleratesCollapse,
      });
    }
  }

  let bannedG1Games = 0;
  let bannedG1Wins = 0;
  let notBannedG1Games = 0;
  let notBannedG1Wins = 0;
  let seriesWithBanInG1 = 0;
  let seriesWithoutBanInG1 = 0;

  const pivotCounts = new Map<string, number>();
  const pivotEvidence = new Map<string, Set<string>>();
  let pivotOpportunityGames = 0;

  for (const series of opponentSeries) {
    const g1 = series.games[0];
    if (!g1) continue;
    const g1Side =
      g1.blueTeamId === targetTeam.id
        ? "blue"
        : g1.redTeamId === targetTeam.id
          ? "red"
          : null;
    if (!g1Side) continue;

    const opponentSide = g1Side === "blue" ? "red" : "blue";
    const xBannedAgainstTargetInG1 = g1.actions.some(
      (a) =>
        a.action === "ban" &&
        a.side === opponentSide &&
        a.championId === championIdToBan
    );

    if (xBannedAgainstTargetInG1) {
      seriesWithBanInG1++;
    } else {
      seriesWithoutBanInG1++;
    }

    for (const game of series.games) {
      if (game.gameNumber > 2) continue;
      const side =
        game.blueTeamId === targetTeam.id
          ? "blue"
          : game.redTeamId === targetTeam.id
            ? "red"
            : null;
      if (!side) continue;

      const won = game.winnerSide === side;
      if (xBannedAgainstTargetInG1) {
        bannedG1Games++;
        if (won) bannedG1Wins++;
        pivotOpportunityGames++;
        for (const act of game.actions) {
          if (act.side === side && act.action === "pick") {
            pivotCounts.set(act.championId, (pivotCounts.get(act.championId) ?? 0) + 1);
            let ev = pivotEvidence.get(act.championId);
            if (!ev) {
              ev = new Set<string>();
              pivotEvidence.set(act.championId, ev);
            }
            ev.add(series.seriesId);
          }
        }
      } else {
        notBannedG1Games++;
        if (won) notBannedG1Wins++;
      }
    }
  }

  const targetWinRateWhenBannedG1 = wilsonInterval(
    bannedG1Wins,
    bannedG1Games,
    input.wilsonOptions
  );
  const targetWinRateWhenNotBannedG1 = wilsonInterval(
    notBannedG1Wins,
    notBannedG1Games,
    input.wilsonOptions
  );
  const winRateDelta =
    targetWinRateWhenBannedG1.proportion - targetWinRateWhenNotBannedG1.proportion;

  const g1G2PivotPicks: PivotCandidate[] = [...pivotCounts.entries()]
    .map(([championId, count]) => ({
      championId,
      estimate: wilsonInterval(count, pivotOpportunityGames, input.wilsonOptions),
      evidenceSeriesIds: [...(pivotEvidence.get(championId) ?? [])].sort(),
    }))
    .sort((a, b) => b.estimate.proportion - a.estimate.proportion || a.championId.localeCompare(b.championId))
    .slice(0, 5);

  const champName = input.championsById.get(championIdToBan)?.name ?? championIdToBan;
  const counterSuggestions: string[] = [];

  if (affectedRoles.length === 0) {
    counterSuggestions.push(
      `Banning ${champName} in G1 does not remove a high-comfort (>= ${Math.round(comfortThreshold * 100)}%) pick from ${targetTeam.name}'s roster; consider redirecting the ban.`
    );
  } else {
    for (const roleImpact of affectedRoles) {
      counterSuggestions.push(
        `Banning ${champName} in G1 strips a ${Math.round(roleImpact.comfortOnBannedChamp * 100)}% comfort pick from ${roleImpact.playerHandle} (${roleImpact.role.toUpperCase()}, ${roleImpact.totalViable} total viable picks).`
      );
    }
  }

  const minSample = input.wilsonOptions?.minSample ?? WHATIF_MIN_SAMPLE;
  const sampleSize = targetWinRateWhenBannedG1.total;
  const insufficient = sampleSize < minSample;
  let recommendation: string | null = null;

  if (insufficient) {
    counterSuggestions.push(
      `${INSUFFICIENT_SAMPLE_LABEL}: only n=${sampleSize} historical G1-G2 games of ${targetTeam.name} with ${champName} banned in G1 (need n >= ${minSample}). No historical recommendation is made.`
    );
  } else {
    const wrBanPct = (targetWinRateWhenBannedG1.proportion * 100).toFixed(1);
    const wrNoBanPct = (targetWinRateWhenNotBannedG1.proportion * 100).toFixed(1);
    const deltaPct = (winRateDelta * 100).toFixed(1);
    const historyLine = `In historical G1-G2 games when ${champName} was banned in G1, ${targetTeam.name} won ${wrBanPct}% (n=${targetWinRateWhenBannedG1.total}, 95% Wilson [${(targetWinRateWhenBannedG1.lower * 100).toFixed(1)}%, ${(targetWinRateWhenBannedG1.upper * 100).toFixed(1)}%]) vs ${wrNoBanPct}% otherwise (delta ${deltaPct} pp).`;
    counterSuggestions.push(historyLine);
    recommendation = historyLine;

    const topPivot = g1G2PivotPicks[0];
    if (topPivot) {
      const pivotName = input.championsById.get(topPivot.championId)?.name ?? topPivot.championId;
      const pivotLine = `Prepare a response for ${pivotName}, their most frequent G1-G2 pivot when ${champName} is banned (${(topPivot.estimate.proportion * 100).toFixed(1)}%, n=${topPivot.estimate.total}).`;
      counterSuggestions.push(pivotLine);
      recommendation = `${historyLine} ${pivotLine}`;
    }
  }

  return {
    targetTeamId: targetTeam.id,
    championIdBanned: championIdToBan,
    sampleSize,
    minSample,
    verdict: insufficient ? INSUFFICIENT_SAMPLE_LABEL : "evidence available",
    recommendation,
    format,
    fearlessMode,
    affectedRoles,
    historical: {
      seriesWithBanInG1,
      seriesWithoutBanInG1,
      targetWinRateWhenBannedG1,
      targetWinRateWhenNotBannedG1,
      winRateDelta,
      g1G2PivotPicks,
    },
    counterSuggestions,
    disclaimer: "Association on historical/synthetic drafts, not causation.",
  };
}
