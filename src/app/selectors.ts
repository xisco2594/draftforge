import type { AppState } from "./state.ts";
import { filterSeriesForTeam } from "./filters.ts";
import { computeDraftEdge, type DraftEdgeResult } from "../engine/draftEdge.ts";
import {
  getCurrentGame,
  getFearlessLockedChampions,
  getNextSlot,
  getTeamIdForSide,
  getSeriesScore,
  validateAction,
} from "../engine/fearless.ts";
import { computePoolPressure, type PoolPressureOptions, type TeamPoolPressureReport } from "../engine/poolPressure.ts";
import { computeOpponentTendencies, type OpponentTendenciesReport } from "../engine/stats.ts";
import { simulateWhatIfBanG1, type WhatIfBanG1Result } from "../engine/whatIf.ts";
import type { Champion, DraftSlot, GameDraftState, HistoricalSeries, Side, Team } from "../engine/types.ts";

export interface CurrentTeams {
  readonly game: GameDraftState;
  readonly blueTeam: Team;
  readonly redTeam: Team;
  readonly nextSlot: DraftSlot | null;
}

export function currentTeams(state: AppState): CurrentTeams {
  const game = getCurrentGame(state.series);
  const { teamsById } = state.dataset.roster;
  const blueTeam = teamsById.get(game.blueTeamId);
  const redTeam = teamsById.get(game.redTeamId);
  if (!blueTeam || !redTeam) throw new Error("Series references a team that is not in the active dataset.");
  return { game, blueTeam, redTeam, nextSlot: getNextSlot(state.series) };
}

export interface PoolReports {
  readonly blue: TeamPoolPressureReport;
  readonly red: TeamPoolPressureReport;
}

export function poolReports(state: AppState, options: PoolPressureOptions = {}): PoolReports {
  const { blueTeam, redTeam } = currentTeams(state);
  return {
    blue: computePoolPressure(blueTeam, state.series, "blue", options),
    red: computePoolPressure(redTeam, state.series, "red", options),
  };
}

/** Rival tendencies computed on the filtered evidence (patch / side / G1 vs G3+). */
export function rivalTendencies(state: AppState): OpponentTendenciesReport {
  const filtered = filterSeriesForTeam(state.dataset.series, state.rivalTeamId, state.filters);
  return computeOpponentTendencies(filtered, state.rivalTeamId, state.dataset.roster.championsById);
}

export function teamTendencies(state: AppState, teamId: string): OpponentTendenciesReport {
  return computeOpponentTendencies(state.dataset.series, teamId, state.dataset.roster.championsById);
}

export function whatIfResult(state: AppState): WhatIfBanG1Result | null {
  if (!state.whatIfChampionId) return null;
  const rival = state.dataset.roster.teamsById.get(state.rivalTeamId);
  if (!rival || !state.dataset.roster.championsById.has(state.whatIfChampionId)) return null;
  return simulateWhatIfBanG1({
    targetTeam: rival,
    opponentSeries: state.dataset.series,
    championIdToBan: state.whatIfChampionId,
    championsById: state.dataset.roster.championsById,
    format: state.series.config.format,
    fearlessMode: state.series.config.fearlessMode,
  });
}

export function edgeResult(state: AppState): DraftEdgeResult {
  const { blueTeam, redTeam } = currentTeams(state);
  return computeDraftEdge(state.series, blueTeam, redTeam, state.dataset.roster.championsById, undefined, {
    blue: teamTendencies(state, blueTeam.id),
    red: teamTendencies(state, redTeam.id),
  });
}

export function evidenceSeries(state: AppState, ids: readonly string[]): HistoricalSeries[] {
  const wanted = new Set(ids);
  return state.dataset.series.filter((s) => wanted.has(s.seriesId));
}

export type ChampionStatus =
  | { readonly kind: "available" }
  | { readonly kind: "used"; readonly detail: string }
  | { readonly kind: "locked"; readonly detail: string }
  | { readonly kind: "complete"; readonly detail: string };

export interface ChampionView {
  readonly champion: Champion;
  readonly status: ChampionStatus;
  /** Sides for which this champion is Fearless-locked in the current game (pick-locked). */
  readonly lockedFor: readonly Side[];
  /** Game where it was last picked (earlier games), if any. */
  readonly pickedInGame: number | null;
}

/** Per champion: can it be chosen for the next slot, and is it Fearless-locked (for which sides)? */
export function championViews(state: AppState): ChampionView[] {
  const series = state.series;
  const nextSlot = getNextSlot(series);
  const game = getCurrentGame(series);
  const lockedBlue = getFearlessLockedChampions(series, series.currentGameIndex, "blue");
  const lockedRed = getFearlessLockedChampions(series, series.currentGameIndex, "red");
  const pickedIn = new Map<string, number>();
  for (let i = 0; i < series.currentGameIndex; i++) {
    const g = series.games[i]!;
    for (const a of g.actions) if (a.action === "pick") pickedIn.set(a.championId, g.gameNumber);
  }
  const usedNow = new Set(game.actions.map((a) => a.championId));
  return state.dataset.roster.champions.map((champion) => {
    const lockedFor: Side[] = [];
    if (lockedBlue.has(champion.id)) lockedFor.push("blue");
    if (lockedRed.has(champion.id)) lockedFor.push("red");
    let status: ChampionStatus = { kind: "available" };
    if (!nextSlot) {
      status = { kind: "complete", detail: "Draft complete" };
    } else if (usedNow.has(champion.id)) {
      status = { kind: "used", detail: "Already banned or picked in this game" };
    } else {
      const check = validateAction(series, { side: nextSlot.side, action: nextSlot.action, championId: champion.id });
      if (!check.valid) {
        status = { kind: "locked", detail: check.message ?? "Fearless-locked" };
      }
    }
    return { champion, status, lockedFor, pickedInGame: pickedIn.get(champion.id) ?? null };
  });
}

export function seriesScoreLine(state: AppState): string {
  const score = getSeriesScore(state.series);
  const game = getCurrentGame(state.series);
  const blue = state.dataset.roster.teamsById.get(game.blueTeamId)?.tag ?? "BLU";
  const red = state.dataset.roster.teamsById.get(game.redTeamId)?.tag ?? "RED";
  return `${blue} ${score.scores[game.blueTeamId] ?? 0} - ${score.scores[game.redTeamId] ?? 0} ${red}`;
}

export function sideOfTeam(state: AppState, teamId: string): Side | null {
  const game = getCurrentGame(state.series);
  if (getTeamIdForSide(game, "blue") === teamId) return "blue";
  if (getTeamIdForSide(game, "red") === teamId) return "red";
  return null;
}
