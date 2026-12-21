import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  NO_PICKS_COMFORT,
  UNKNOWN_COMFORT_PRIOR,
  computeDraftEdge,
  computeTeamComfort,
  formatEdgeIndex,
  type PickInput,
} from "../src/engine/draftEdge.ts";
import { applyAction, createSeries, getNextSlot } from "../src/engine/fearless.ts";
import { ROLES, type Player, type Role, type SeriesState, type Team } from "../src/engine/types.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

type Pools = Partial<Record<Role, readonly (readonly [string, number])[]>>;

function makeTeam(id: string, pools: Pools): Team {
  const players = {} as Record<Role, Player>;
  for (const role of ROLES) {
    players[role] = {
      id: `${id}-${role}`,
      handle: `${id}${role}`,
      role,
      pool: (pools[role] ?? []).map(([championId, comfort]) => ({ championId, comfort })),
    };
  }
  return { id, name: id, tag: id.toUpperCase(), players };
}

const picks = (...ids: string[]): PickInput[] => ids.map((championId) => ({ championId }));

describe("computeTeamComfort (one-to-one assignment, no per-champion maximum)", () => {
  it("regression: one player with high comfort on two champions cannot justify both picks", () => {
    // The old averageComfort took the maximum comfort of each champion across all players: (0.9 + 0.9) / 2 = 0.9.
    const team = makeTeam("a", { mid: [["A", 0.9], ["B", 0.9]] });
    const res = computeTeamComfort(team, picks("A", "B"));
    expect(res.average).toBeCloseTo((0.9 + UNKNOWN_COMFORT_PRIOR) / 2, 12);
    expect(res.average).toBeLessThan(0.9);
    expect(res.unknownCount).toBe(1);
    expect(res.assignments.filter((a) => a.known)).toHaveLength(1);
  });

  it("finds the optimal matching, not a greedy one", () => {
    const team = makeTeam("a", {
      top: [["A", 0.9], ["B", 0.8]],
      mid: [["A", 0.85], ["B", 0.1]],
    });
    const res = computeTeamComfort(team, picks("A", "B"));
    // Greedy (A to its best player = top 0.9) forces B to mid 0.1 => 1.0. Optimal: A to mid 0.85, B to top 0.8 => 1.65.
    expect(res.average).toBeCloseTo(1.65 / 2, 12);
    const byChamp = Object.fromEntries(res.assignments.map((a) => [a.championId, a.role]));
    expect(byChamp).toEqual({ A: "mid", B: "top" });
  });

  it("keeps a recorded low comfort low: no artificial 0.35 floor", () => {
    const team = makeTeam("a", { top: [["A", 0.1]] });
    const res = computeTeamComfort(team, picks("A"));
    expect(res.average).toBeCloseTo(0.1, 12);
    expect(res.assignments[0]).toMatchObject({ known: true, comfort: 0.1, role: "top" });
  });

  it("distinguishes unknown comfort (prior, flagged) from known low comfort", () => {
    const team = makeTeam("a", { top: [["A", 0.05]] });
    const known = computeTeamComfort(team, picks("A"));
    const unknown = computeTeamComfort(team, picks("Z"));
    expect(known.unknownCount).toBe(0);
    expect(unknown.unknownCount).toBe(1);
    expect(unknown.average).toBeCloseTo(UNKNOWN_COMFORT_PRIOR, 12);
    expect(unknown.assignments[0]!.known).toBe(false);
  });

  it("respects the pick's role: only that role's player can be matched", () => {
    const team = makeTeam("a", { mid: [["X", 0.95]], top: [["X", 0.2]] });
    const asTop = computeTeamComfort(team, [{ championId: "X", role: "top" }]);
    expect(asTop.average).toBeCloseTo(0.2, 12);
    expect(asTop.assignments[0]!.role).toBe("top");
    const asMid = computeTeamComfort(team, [{ championId: "X", role: "mid" }]);
    expect(asMid.average).toBeCloseTo(0.95, 12);
    // Role without any record for that role's player => prior, flagged unknown (the mid player's 0.95 is NOT borrowed).
    const asSupport = computeTeamComfort(team, [{ championId: "X", role: "support" }]);
    expect(asSupport.average).toBeCloseTo(UNKNOWN_COMFORT_PRIOR, 12);
    expect(asSupport.unknownCount).toBe(1);
  });

  it("two picks that claim the same role share one player: the second is unmatched", () => {
    const team = makeTeam("a", { mid: [["A", 0.9], ["B", 0.7]] });
    const res = computeTeamComfort(team, [
      { championId: "A", role: "mid" },
      { championId: "B", role: "mid" },
    ]);
    expect(res.average).toBeCloseTo((0.9 + UNKNOWN_COMFORT_PRIOR) / 2, 12);
    expect(res.unknownCount).toBe(1);
  });

  it("returns the neutral value without picks and handles more picks than players", () => {
    const team = makeTeam("a", {});
    expect(computeTeamComfort(team, []).average).toBe(NO_PICKS_COMFORT);
    const six = computeTeamComfort(team, picks("a", "b", "c", "d", "e", "f"));
    expect(six.assignments).toHaveLength(6);
    expect(six.average).toBeCloseTo(UNKNOWN_COMFORT_PRIOR, 12);
  });

  it("property: average stays in [0, 1] and does not depend on the order of role-less picks", () => {
    const champs = ["A", "B", "C", "D", "E", "F"];
    const pool = fc.array(fc.tuple(fc.constantFrom(...champs), fc.double({ min: 0, max: 1, noNaN: true })), { maxLength: 6 });
    fc.assert(
      fc.property(pool, pool, pool, fc.shuffledSubarray(champs, { minLength: 1, maxLength: 5 }), (p1, p2, p3, chosen) => {
        const team = makeTeam("p", { top: dedupe(p1), mid: dedupe(p2), bot: dedupe(p3) });
        const a = computeTeamComfort(team, picks(...chosen));
        const b = computeTeamComfort(team, picks(...[...chosen].reverse()));
        expect(a.average).toBeGreaterThanOrEqual(0);
        expect(a.average).toBeLessThanOrEqual(1);
        expect(a.average).toBeCloseTo(b.average, 9);
        // an assignment never reuses a player
        const used = a.assignments.map((x) => x.playerId).filter((x) => x !== null);
        expect(new Set(used).size).toBe(used.length);
      }),
      { numRuns: 120 }
    );
  });
});

function dedupe(entries: readonly (readonly [string, number])[]): (readonly [string, number])[] {
  const m = new Map<string, number>();
  for (const [id, c] of entries) if (!m.has(id)) m.set(id, c);
  return [...m.entries()];
}

describe("computeDraftEdge: heuristic index semantics", () => {
  const dataset = generateSyntheticDataset({ seed: 20261221, seriesCount: 30 });
  const teams = dataset.roster.teams;
  const blue = teams[0]!;
  const red = teams[1]!;
  const ids = dataset.roster.champions.map((c) => c.id);

  function draft(steps: number): SeriesState {
    let s = createSeries({ seriesId: "x", patch: "P1", blueTeamId: blue.id, redTeamId: red.id, format: "bo3", fearlessMode: "shared" });
    for (let i = 0; i < steps; i++) {
      const slot = getNextSlot(s)!;
      const used = new Set(s.games[0]!.actions.map((a) => a.championId));
      const champ = ids.filter((id) => !used.has(id))[i * 3 % (ids.length - used.size)]!;
      s = applyAction(s, { side: slot.side, action: slot.action, championId: champ });
    }
    return s;
  }

  it("never claims a calibrated probability and formats the index as a 0-100 score", () => {
    const edge = computeDraftEdge(draft(12), blue, red, dataset.roster.championsById);
    expect(edge.calibrated).toBe(false);
    expect(edge.label).toBe("Heuristic edge index (not a win probability)");
    expect(edge.disclaimer).toMatch(/not a win probability/);
    expect(edge).not.toHaveProperty("blueWinProbability");
    expect(formatEdgeIndex(0.5834)).toBe("58.3 / 100");
  });

  it("reports how comfort was matched for each side", () => {
    const edge = computeDraftEdge(draft(14), blue, red, dataset.roster.championsById);
    const state = draft(14);
    const bluePicks = state.games[0]!.actions.filter((a) => a.side === "blue" && a.action === "pick").length;
    expect(edge.comfort.blue.assignments).toHaveLength(bluePicks);
    expect(edge.comfort.blue.assignments.length).toBeGreaterThan(0);
    const comfortFactor = edge.factors.find((f) => f.key === "playerComfort")!;
    expect(comfortFactor.rawDelta).toBeCloseTo(edge.comfort.blue.average - edge.comfort.red.average, 12);
  });

  it("is deterministic", () => {
    const s = draft(16);
    const a = computeDraftEdge(s, blue, red, dataset.roster.championsById);
    const b = computeDraftEdge(s, blue, red, dataset.roster.championsById);
    expect(a).toEqual(b);
  });
});
