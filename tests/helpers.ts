import { championViews } from "../src/app/selectors.ts";
import { buildSyntheticActiveDataset } from "../src/app/dataset.ts";
import { createInitialState, reducer, type Action, type AppState } from "../src/app/state.ts";
import { getNextSlot } from "../src/engine/fearless.ts";
import type { Side } from "../src/engine/types.ts";

export const dataset = buildSyntheticActiveDataset(120);

export function fresh(overrides: Partial<AppState> = {}): AppState {
  return { ...createInitialState(dataset), ...overrides };
}

export function dispatchAll(state: AppState, actions: readonly Action[]): AppState {
  return actions.reduce(reducer, state);
}

/** Picks the first available champion for each remaining slot of the current game. */
export function draftCurrentGame(state: AppState, offset = 0): AppState {
  let s = state;
  while (getNextSlot(s.series)) {
    const available = championViews(s).filter((v) => v.status.kind === "available");
    const choice = available[(offset + s.series.games[s.series.currentGameIndex]!.actions.length * 7) % available.length]!;
    s = reducer(s, { type: "pick", championId: choice.champion.id });
  }
  return s;
}

export function playGames(state: AppState, count: number, winner: Side = "blue"): AppState {
  let s = state;
  for (let i = 0; i < count; i++) {
    s = draftCurrentGame(s, i * 3);
    s = reducer(s, { type: "completeGame", winner });
  }
  return s;
}
