import { describe, expect, it } from "vitest";
import { currentPrepStep } from "../src/App.tsx";
import { reducer } from "../src/app/state.ts";
import { getSeriesScore } from "../src/engine/fearless.ts";
import { draftCurrentGame, fresh, playGames } from "./helpers.ts";

function start(format: "bo1" | "bo3" | "bo5", fearlessMode: "shared" | "per_team" | "off") {
  const base = fresh();
  return reducer(base, {
    type: "newSeries",
    input: {
      format,
      fearlessMode,
      patch: base.series.patch,
      ourTeamId: base.ourTeamId,
      rivalTeamId: base.rivalTeamId,
      ourSide: "blue",
    },
  });
}

describe("currentPrepStep", () => {
  it("starts on Create a series, then Ban & pick once the draft has actions", () => {
    const empty = start("bo5", "shared");
    expect(currentPrepStep("board", empty)).toBe(1);
    const drafted = reducer(empty, { type: "pick", championId: empty.dataset.roster.champions[0]!.id });
    expect(currentPrepStep("board", drafted)).toBe(2);
  });

  it("never returns the Undo step; Undo is a board action, not a destination", () => {
    const drafted = reducer(start("bo5", "shared"), { type: "pick", championId: start("bo5", "shared").dataset.roster.champions[0]!.id });
    expect(currentPrepStep("board", drafted)).not.toBe(3);
  });

  it("marks Finish Game 1 when the draft is complete and the winner is not recorded", () => {
    const complete = draftCurrentGame(start("bo5", "shared"));
    expect(currentPrepStep("board", complete)).toBe(4);
  });

  it("marks Fearless locks on Game 2 when Fearless is on, and Ban & pick when it is off", () => {
    const game2 = playGames(start("bo5", "shared"), 1);
    expect(game2.series.currentGameIndex).toBe(1);
    expect(currentPrepStep("board", game2)).toBe(5);
    const standard = playGames(start("bo5", "off"), 1);
    expect(currentPrepStep("board", standard)).toBe(2);
  });

  it("handles a finished series before any board step, including a finished Bo1", () => {
    const bo1 = playGames(start("bo1", "shared"), 1);
    expect(getSeriesScore(bo1.series).finished).toBe(true);
    expect(currentPrepStep("board", bo1)).toBe(8);
    let bo5 = start("bo5", "shared");
    for (let i = 0; i < 5 && !getSeriesScore(bo5.series).finished; i++) bo5 = playGames(bo5, 1);
    expect(getSeriesScore(bo5.series).finished).toBe(true);
    expect(currentPrepStep("board", bo5)).toBe(8);
  });

  it("keeps Trends, What-If and Report on their own steps", () => {
    const state = fresh();
    expect(currentPrepStep("tendencies", state)).toBe(6);
    expect(currentPrepStep("whatif", state)).toBe(7);
    expect(currentPrepStep("report", state)).toBe(8);
  });
});
