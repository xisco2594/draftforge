import { describe, expect, it } from "vitest";
import { DEMO_SCENARIOS, buildDemoState, parseDemoScenario } from "../src/app/demo.ts";
import { getSeriesScore, validateSeriesState } from "../src/engine/fearless.ts";
import { whatIfResult } from "../src/app/selectors.ts";
import { fresh } from "./helpers.ts";

describe("demo scenarios (?demo=...) used for reproducible screenshots", () => {
  it("parses only known scenario names", () => {
    expect(parseDemoScenario("?demo=game2-locks")).toBe("game2-locks");
    expect(parseDemoScenario("?x=1&demo=edge-midgame")).toBe("edge-midgame");
    expect(parseDemoScenario("?demo=drop-table")).toBeNull();
    expect(parseDemoScenario("")).toBeNull();
  });

  it("every scenario yields a legal series and says it is a demo on synthetic data", () => {
    for (const sc of DEMO_SCENARIOS) {
      const s = buildDemoState(fresh(), sc);
      expect(validateSeriesState(s.series).valid, sc).toBe(true);
      expect(s.notice?.text, sc).toContain("synthetic pack");
    }
  });

  it("game2-locks has game 1 finished and game 2 started; edge-midgame has 14 actions; whatif-insufficient is blocked", () => {
    const g2 = buildDemoState(fresh(), "game2-locks").series;
    expect(g2.games).toHaveLength(2);
    expect(g2.games[0]!.winnerSide).toBe("blue");
    expect(g2.games[1]!.actions).toHaveLength(4);
    expect(getSeriesScore(g2).finished).toBe(false);
    expect(buildDemoState(fresh(), "edge-midgame").series.games[0]!.actions).toHaveLength(14);
    expect(whatIfResult(buildDemoState(fresh(), "whatif-insufficient"))?.verdict).toBe("insufficient sample");
  });
});
