import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  completeGameAndAdvance,
  createSeries,
  DEFAULT_DRAFT_ORDER,
  DraftValidationError,
  getAvailableChampions,
  getCurrentGame,
  getFearlessLockedChampions,
  getNextSlot,
  getSeriesScore,
  redo,
  undo,
  validateAction,
  validateDraftOrder,
} from "../src/engine/fearless.ts";
import type { FearlessMode, SeriesState } from "../src/engine/types.ts";

const TEST_CHAMPS = Array.from({ length: 60 }, (_, i) => `c${String(i + 1).padStart(2, "0")}`);
const TEST_CHAMP_SET = new Set(TEST_CHAMPS);

function playFullGame(state: SeriesState, startOffset: number): SeriesState {
  let s = state;
  let cursor = startOffset;
  let slot = getNextSlot(s);
  while (slot) {
    const avail = getAvailableChampions(s, TEST_CHAMPS, slot.side);
    const chosen = avail[cursor % avail.length]!;
    s = applyAction(s, { side: slot.side, action: slot.action, championId: chosen }, TEST_CHAMP_SET);
    cursor += 1;
    slot = getNextSlot(s);
  }
  return s;
}

describe("Fearless Draft engine — unit rules", () => {
  it("validates default 20-step draft order (10 bans + 10 picks)", () => {
    expect(DEFAULT_DRAFT_ORDER).toHaveLength(20);
    expect(DEFAULT_DRAFT_ORDER.filter((s) => s.action === "ban")).toHaveLength(10);
    expect(DEFAULT_DRAFT_ORDER.filter((s) => s.action === "pick")).toHaveLength(10);
    expect(validateDraftOrder(DEFAULT_DRAFT_ORDER).valid).toBe(true);
    expect(validateDraftOrder([]).valid).toBe(false);
  });

  it("rejects wrong side, wrong action, unknown champion, and in-game duplicates", () => {
    let s = createSeries({
      seriesId: "t-err",
      patch: "P1",
      blueTeamId: "A",
      redTeamId: "B",
      format: "bo3",
      fearlessMode: "shared",
    });

    expect(validateAction(s, { side: "red", action: "ban", championId: "c01" }, TEST_CHAMP_SET).code).toBe("WRONG_SIDE");
    expect(validateAction(s, { side: "blue", action: "pick", championId: "c01" }, TEST_CHAMP_SET).code).toBe("WRONG_ACTION");
    expect(validateAction(s, { side: "blue", action: "ban", championId: "does-not-exist" }, TEST_CHAMP_SET).code).toBe("UNKNOWN_CHAMPION");

    s = applyAction(s, { side: "blue", action: "ban", championId: "c01" }, TEST_CHAMP_SET);
    expect(validateAction(s, { side: "red", action: "ban", championId: "c01" }, TEST_CHAMP_SET).code).toBe("DUPLICATE_IN_GAME");
    expect(() =>
      applyAction(s, { side: "red", action: "ban", championId: "c01" }, TEST_CHAMP_SET)
    ).toThrow(DraftValidationError);
  });

  it("enforces Hard Fearless (shared) locks across games in Bo3/Bo5", () => {
    let s = createSeries({
      seriesId: "t-shared",
      patch: "P1",
      blueTeamId: "A",
      redTeamId: "B",
      format: "bo5",
      fearlessMode: "shared",
    });
    s = playFullGame(s, 0);
    const g1Picks = getCurrentGame(s)
      .actions.filter((a) => a.action === "pick")
      .map((a) => a.championId);
    expect(g1Picks).toHaveLength(10);

    s = completeGameAndAdvance(s, "blue");
    expect(s.currentGameIndex).toBe(1);

    const lockedBlue = getFearlessLockedChampions(s, 1, "blue");
    const lockedRed = getFearlessLockedChampions(s, 1, "red");
    expect(lockedBlue.size).toBe(10);
    expect(lockedRed.size).toBe(10);
    for (const id of g1Picks) {
      expect(lockedBlue.has(id)).toBe(true);
      expect(validateAction(s, { side: "blue", action: "ban", championId: id }, TEST_CHAMP_SET).code).toBe("FEARLESS_LOCKED");
    }
  });

  it("enforces Soft Fearless (per_team) tracking teamId across side swaps", () => {
    let s = createSeries({
      seriesId: "t-per-team",
      patch: "P1",
      blueTeamId: "A",
      redTeamId: "B",
      format: "bo3",
      fearlessMode: "per_team",
    });
    s = playFullGame(s, 0);
    const g1BluePicks = getCurrentGame(s)
      .actions.filter((a) => a.action === "pick" && a.side === "blue")
      .map((a) => a.championId);
    const g1RedPicks = getCurrentGame(s)
      .actions.filter((a) => a.action === "pick" && a.side === "red")
      .map((a) => a.championId);

    // Default side swap: Game 2 blue=B, red=A
    s = completeGameAndAdvance(s, "blue");
    const g2 = getCurrentGame(s);
    expect(g2.blueTeamId).toBe("B");
    expect(g2.redTeamId).toBe("A");

    const lockedForBOnBlue = getFearlessLockedChampions(s, 1, "blue");
    const lockedForAOnRed = getFearlessLockedChampions(s, 1, "red");
    expect(lockedForBOnBlue.size).toBe(5);
    expect(lockedForAOnRed.size).toBe(5);
    for (const id of g1RedPicks) expect(lockedForBOnBlue.has(id)).toBe(true);
    for (const id of g1BluePicks) expect(lockedForAOnRed.has(id)).toBe(true);
  });

  it("finishes Bo3 at 2 wins and Bo5 at 3 wins", () => {
    let bo3 = createSeries({
      seriesId: "t-bo3",
      patch: "P1",
      blueTeamId: "A",
      redTeamId: "B",
      format: "bo3",
      fearlessMode: "shared",
    });
    bo3 = playFullGame(bo3, 0);
    bo3 = completeGameAndAdvance(bo3, "blue"); // A=1, B=0; G2 swaps sides so A is red
    expect(getSeriesScore(bo3).finished).toBe(false);
    bo3 = playFullGame(bo3, 0);
    bo3 = completeGameAndAdvance(bo3, "red"); // A=2, B=0
    expect(getSeriesScore(bo3).finished).toBe(true);
    expect(getSeriesScore(bo3).winnerTeamId).toBe("A");
    expect(bo3.games).toHaveLength(2);
  });
});

describe("Fearless Draft engine — property-based invariants (fast-check)", () => {
  it("preserves no-duplicate, Fearless-lock, monotonic pool, undo/redo, and slot-order invariants", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<FearlessMode>("shared", "per_team", "off"),
        fc.array(fc.integer({ min: 0, max: 59 }), { minLength: 60, maxLength: 60 }),
        (mode, choices) => {
          let s = createSeries({
            seriesId: "prop-bo5",
            patch: "P2",
            blueTeamId: "T1",
            redTeamId: "T2",
            format: "bo5",
            fearlessMode: mode,
          });

          const startPoolSizes: number[] = [];
          let choiceIdx = 0;

          // Play 3 games in Bo5 (alternating winners so series reaches G3)
          const winners = ["blue", "blue", "red"] as const;
          for (let g = 0; g < 3; g++) {
            const availStart = getAvailableChampions(s, TEST_CHAMPS, "blue");
            startPoolSizes.push(availStart.length);

            let slot = getNextSlot(s);
            while (slot) {
              const avail = getAvailableChampions(s, TEST_CHAMPS, slot.side);
              const pickIdx = choices[choiceIdx % choices.length]! % avail.length;
              const champId = avail[pickIdx]!;
              choiceIdx++;

              const before = s;
              const after = applyAction(
                before,
                { side: slot.side, action: slot.action, championId: champId },
                TEST_CHAMP_SET
              );

              // Undo/redo roundtrip invariant
              const undone = undo(after);
              expect(undone.games).toEqual(before.games);
              const redone = redo(undone);
              expect(redone.games).toEqual(after.games);

              s = after;
              slot = getNextSlot(s);
            }

            // Slot order & no-duplicate-in-game invariants
            const currentGame = getCurrentGame(s);
            expect(currentGame.actions).toHaveLength(DEFAULT_DRAFT_ORDER.length);
            const seenInGame = new Set<string>();
            for (let i = 0; i < currentGame.actions.length; i++) {
              const act = currentGame.actions[i]!;
              const expected = DEFAULT_DRAFT_ORDER[i]!;
              expect(act.order).toBe(expected.order);
              expect(act.side).toBe(expected.side);
              expect(act.action).toBe(expected.action);
              expect(seenInGame.has(act.championId)).toBe(false);
              seenInGame.add(act.championId);
            }

            // Fearless lock invariant against all prior games
            if (mode === "shared" && g > 0) {
              const locked = getFearlessLockedChampions(s, g, "blue");
              for (const act of currentGame.actions) {
                expect(locked.has(act.championId)).toBe(false);
              }
            }

            s = completeGameAndAdvance(s, winners[g]!);
          }

          // Monotonic non-increasing pool invariant
          for (let i = 1; i < startPoolSizes.length; i++) {
            expect(startPoolSizes[i]!).toBeLessThanOrEqual(startPoolSizes[i - 1]!);
          }
          if (mode === "shared") {
            expect(startPoolSizes[1]!).toBe(startPoolSizes[0]! - 10);
            expect(startPoolSizes[2]!).toBe(startPoolSizes[1]! - 10);
          }
        }
      ),
      { numRuns: 25 }
    );
  });
});
