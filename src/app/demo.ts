/**
 * Reproducible demo scenarios for screenshots and the smoke run: open the built app with ?demo=<name> (for example
 * index.html?demo=game2-locks#/board). Every scenario is built from the 100% synthetic pack through the normal reducer,
 * so it shows exactly what a user could reach by clicking. Without the query parameter nothing here runs.
 */
import { getNextSlot } from "../engine/fearless.ts";
import { championViews, whatIfResult } from "./selectors.ts";
import { reducer, type AppState } from "./state.ts";

export const DEMO_SCENARIOS = ["game2-locks", "edge-midgame", "pool-alert", "whatif-insufficient"] as const;
export type DemoScenario = (typeof DEMO_SCENARIOS)[number];

export function parseDemoScenario(search: string): DemoScenario | null {
  const value = new URLSearchParams(search).get("demo");
  return (DEMO_SCENARIOS as readonly string[]).includes(value ?? "") ? (value as DemoScenario) : null;
}

function pickSteps(state: AppState, steps: number, offset: number): AppState {
  let s = state;
  for (let i = 0; i < steps && getNextSlot(s.series); i++) {
    const available = championViews(s).filter((v) => v.status.kind === "available");
    const game = s.series.games[s.series.currentGameIndex]!;
    const choice = available[(offset + game.actions.length * 7) % available.length];
    if (!choice) break;
    s = reducer(s, { type: "pick", championId: choice.champion.id });
  }
  return s;
}

export function buildDemoState(base: AppState, scenario: DemoScenario): AppState {
  let s = base;
  switch (scenario) {
    case "game2-locks":
      s = reducer(pickSteps(s, 20, 0), { type: "completeGame", winner: "blue" });
      s = pickSteps(s, 4, 3);
      break;
    case "edge-midgame":
      s = pickSteps(s, 14, 5);
      break;
    case "pool-alert": {
      const narrow = s.dataset.planted?.narrowPoolTeamId;
      if (narrow) {
        s = reducer(s, {
          type: "newSeries",
          input: { format: "bo5", fearlessMode: "shared", patch: "P1", ourTeamId: narrow, rivalTeamId: s.rivalTeamId, ourSide: "blue" },
        });
      }
      break;
    }
    case "whatif-insufficient": {
      for (const c of s.dataset.roster.champions) {
        const candidate = { ...s, whatIfChampionId: c.id };
        if (whatIfResult(candidate)?.verdict === "insufficient sample") {
          s = candidate;
          break;
        }
      }
      break;
    }
  }
  return { ...s, notice: { kind: "info", text: `Demo scenario "${scenario}" on the synthetic pack. Remove ?demo from the address to start fresh.` } };
}
