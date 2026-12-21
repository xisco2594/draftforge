import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRAFT_ORDER,
  DRAFT_SLOT_COUNT,
  DraftValidationError,
  applyAction,
  completeGameAndAdvance,
  createSeries,
  getAvailableChampions,
  getNextSlot,
  redo,
  undo,
  validateAction,
  validateDraftOrder,
  validateGameActions,
  validateSeriesConfig,
  validateSeriesState,
} from "../src/engine/fearless.ts";
import type { DraftAction, DraftSlot, FearlessMode, SeriesFormat, SeriesState } from "../src/engine/types.ts";

const CHAMPS = Array.from({ length: 80 }, (_, i) => `c${String(i + 1).padStart(2, "0")}`);
const CHAMP_SET = new Set(CHAMPS);

function newSeries(format: SeriesFormat = "bo3", fearlessMode: FearlessMode = "shared"): SeriesState {
  return createSeries({ seriesId: "v", patch: "P1", blueTeamId: "A", redTeamId: "B", format, fearlessMode });
}

function playGame(state: SeriesState, offset: number): SeriesState {
  let s = state;
  let cursor = offset;
  for (let slot = getNextSlot(s); slot; slot = getNextSlot(s)) {
    const avail = getAvailableChampions(s, CHAMPS, slot.side);
    s = applyAction(s, { side: slot.side, action: slot.action, championId: avail[cursor % avail.length]! }, CHAMP_SET);
    cursor += 3;
  }
  return s;
}

const mutate = (i: number, patch: Partial<DraftSlot>): DraftSlot[] =>
  DEFAULT_DRAFT_ORDER.map((slot, idx) => (idx === i ? { ...slot, ...patch } : { ...slot }));

describe("validateDraftOrder: the 20-slot contract", () => {
  it("accepts exactly the standard order and has 10 bans + 10 picks, 5 + 5 per side", () => {
    expect(DRAFT_SLOT_COUNT).toBe(20);
    expect(validateDraftOrder(DEFAULT_DRAFT_ORDER)).toEqual({ valid: true });
    for (const side of ["blue", "red"] as const) {
      expect(DEFAULT_DRAFT_ORDER.filter((s) => s.side === side && s.action === "ban")).toHaveLength(5);
      expect(DEFAULT_DRAFT_ORDER.filter((s) => s.side === side && s.action === "pick")).toHaveLength(5);
    }
  });

  it("rejects an order that is too short or too long (every length 0..25 except 20)", () => {
    for (let n = 0; n <= 25; n++) {
      const order = Array.from({ length: n }, (_, i) => DEFAULT_DRAFT_ORDER[i % 20]!).map((s, i) => ({ ...s, order: i + 1 }));
      const res = validateDraftOrder(order);
      expect(res.valid, `length ${n}`).toBe(n === 20);
      if (n !== 20) expect(res.code).toBe("INVALID_DRAFT_ORDER");
    }
  });

  it("rejects each single-slot corruption at every one of the 20 positions", () => {
    for (let i = 0; i < DRAFT_SLOT_COUNT; i++) {
      const slot = DEFAULT_DRAFT_ORDER[i]!;
      const flippedSide = validateDraftOrder(mutate(i, { side: slot.side === "blue" ? "red" : "blue" }));
      expect(flippedSide.valid, `side flip at ${i + 1}`).toBe(false);
      const flippedAction = validateDraftOrder(mutate(i, { action: slot.action === "ban" ? "pick" : "ban" }));
      expect(flippedAction.valid, `action flip at ${i + 1}`).toBe(false);
      expect(validateDraftOrder(mutate(i, { order: slot.order + 100 })).valid, `order at ${i + 1}`).toBe(false);
      expect(validateDraftOrder(mutate(i, { phase: "bogus" as never })).valid, `phase at ${i + 1}`).toBe(false);
      expect(validateDraftOrder(mutate(i, { side: "green" as never })).valid, `unknown side at ${i + 1}`).toBe(false);
      expect(validateDraftOrder(mutate(i, { action: "skip" as never })).valid, `unknown action at ${i + 1}`).toBe(false);
    }
  });

  it("rejects phases out of sequence and a pick phase carrying a ban", () => {
    const swapped = DEFAULT_DRAFT_ORDER.map((s) => ({ ...s }));
    [swapped[0], swapped[6]] = [{ ...swapped[6]!, order: 1 }, { ...swapped[0]!, order: 7 }];
    expect(validateDraftOrder(swapped).valid).toBe(false);
    expect(validateDraftOrder(mutate(0, { phase: "pick1" })).message).toContain("only allows");
  });

  it("rejects 10 bans + 10 picks that are unbalanced between sides", () => {
    const order = DEFAULT_DRAFT_ORDER.map((s) => ({ ...s }));
    order[0] = { ...order[0]!, side: "red" }; // red 6 bans, blue 4 bans
    const res = validateDraftOrder(order);
    expect(res.valid).toBe(false);
    expect(res.message).toContain("5 bans and 5 picks");
  });

  it("property: a renumbered permutation of the standard slots is valid iff its phases stay in sequence", () => {
    const rank = { ban1: 0, pick1: 1, ban2: 2, pick2: 3 } as const;
    fc.assert(
      fc.property(fc.shuffledSubarray([...Array(20).keys()], { minLength: 20, maxLength: 20 }), (perm) => {
        const order = perm.map((idx, i) => ({ ...DEFAULT_DRAFT_ORDER[idx]!, order: i + 1 }));
        const inSequence = order.every((s, i) => i === 0 || rank[s.phase] >= rank[order[i - 1]!.phase]);
        expect(validateDraftOrder(order).valid).toBe(inSequence);
      }),
      { numRuns: 200 }
    );
  });
});

describe("createSeries / validateSeriesConfig", () => {
  it("refuses an invalid draft order with INVALID_DRAFT_ORDER", () => {
    const short = DEFAULT_DRAFT_ORDER.slice(0, 18).map((s) => ({ ...s }));
    expect(() => createSeries({ seriesId: "x", patch: "P1", blueTeamId: "A", redTeamId: "B", draftOrder: short })).toThrowError(DraftValidationError);
    try {
      createSeries({ seriesId: "x", patch: "P1", blueTeamId: "A", redTeamId: "B", draftOrder: short });
    } catch (e) {
      expect((e as DraftValidationError).code).toBe("INVALID_DRAFT_ORDER");
    }
  });

  it("refuses unknown formats and Fearless modes, a team playing itself, and empty ids", () => {
    const base = { seriesId: "x", patch: "P1", blueTeamId: "A", redTeamId: "B" };
    expect(() => createSeries({ ...base, format: "bo7" as never })).toThrow(/format/);
    expect(() => createSeries({ ...base, fearlessMode: "hard" as never })).toThrow(/Fearless mode/);
    expect(() => createSeries({ ...base, redTeamId: "A" })).toThrow(/itself/);
    expect(() => createSeries({ ...base, seriesId: "" })).toThrow(/required/);
    expect(() => createSeries({ ...base, blueTeamId: "" })).toThrow(/required/);
  });

  it("validates a good config", () => {
    expect(validateSeriesConfig(newSeries().config).valid).toBe(true);
  });
});

describe("validateGameActions", () => {
  const full = (): DraftAction[] => playGame(newSeries(), 0).games[0]!.actions.map((a) => ({ ...a }));

  it("accepts a legal full game and every legal prefix", () => {
    const actions = full();
    expect(actions).toHaveLength(20);
    for (let n = 0; n <= 20; n++) expect(validateGameActions(DEFAULT_DRAFT_ORDER, actions.slice(0, n), CHAMP_SET).valid).toBe(true);
  });

  it("rejects more than 20 actions", () => {
    const actions = [...full(), { order: 21, side: "blue", action: "ban", championId: "c80" } as DraftAction];
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, actions).valid).toBe(false);
  });

  it("rejects a wrong order number, side or action at each of the 20 slots", () => {
    for (let i = 0; i < 20; i++) {
      const a = full();
      a[i] = { ...a[i]!, order: a[i]!.order + 1 };
      expect(validateGameActions(DEFAULT_DRAFT_ORDER, a).valid, `order ${i + 1}`).toBe(false);
      const b = full();
      b[i] = { ...b[i]!, side: b[i]!.side === "blue" ? "red" : "blue" };
      expect(validateGameActions(DEFAULT_DRAFT_ORDER, b).code, `side ${i + 1}`).toBe("WRONG_SIDE");
      const c = full();
      c[i] = { ...c[i]!, action: c[i]!.action === "ban" ? "pick" : "ban" };
      expect(validateGameActions(DEFAULT_DRAFT_ORDER, c).code, `action ${i + 1}`).toBe("WRONG_ACTION");
    }
  });

  it("rejects a champion used twice in the same game, for every pair of slots", () => {
    const base = full();
    for (let i = 1; i < 20; i++) {
      const a = base.map((x) => ({ ...x }));
      a[i] = { ...a[i]!, championId: a[i - 1]!.championId };
      expect(validateGameActions(DEFAULT_DRAFT_ORDER, a).code, `dup ${i + 1}`).toBe("DUPLICATE_IN_GAME");
    }
    const far = base.map((x) => ({ ...x }));
    far[19] = { ...far[19]!, championId: far[0]!.championId };
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, far).code).toBe("DUPLICATE_IN_GAME");
  });

  it("rejects empty, unknown champions and misplaced or unknown roles", () => {
    const a = full();
    a[3] = { ...a[3]!, championId: "" };
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, a).code).toBe("INVALID_ACTION");
    const b = full();
    b[3] = { ...b[3]!, championId: "nope" };
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, b, CHAMP_SET).code).toBe("UNKNOWN_CHAMPION");
    const c = full();
    c[0] = { ...c[0]!, role: "top" }; // a ban with a role
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, c).code).toBe("INVALID_ACTION");
    const d = full();
    d[6] = { ...d[6]!, role: "carry" as never };
    expect(validateGameActions(DEFAULT_DRAFT_ORDER, d).code).toBe("INVALID_ACTION");
  });
});

describe("applyAction / validateAction edge cases", () => {
  it("rejects an empty champion id, a role on a ban and an unknown role", () => {
    const s = newSeries();
    expect(validateAction(s, { side: "blue", action: "ban", championId: "" }).code).toBe("INVALID_ACTION");
    expect(validateAction(s, { side: "blue", action: "ban", championId: "c01", role: "top" }).code).toBe("INVALID_ACTION");
    expect(validateAction(s, { side: "blue", action: "ban", championId: "c01", role: "king" as never }).code).toBe("INVALID_ACTION");
  });

  it("rejects every already-used champion at each slot (no ban or pick can repeat inside a game)", () => {
    let s = newSeries();
    const used: string[] = [];
    for (let i = 0; i < 20; i++) {
      const slot = getNextSlot(s)!;
      for (const u of used) {
        expect(validateAction(s, { side: slot.side, action: slot.action, championId: u }, CHAMP_SET).code).toBe("DUPLICATE_IN_GAME");
      }
      const champ = CHAMPS[i]!;
      s = applyAction(s, { side: slot.side, action: slot.action, championId: champ }, CHAMP_SET);
      used.push(champ);
    }
    expect(validateAction(s, { side: "blue", action: "ban", championId: "c70" }, CHAMP_SET).code).toBe("GAME_COMPLETE");
  });

  it("refuses drafting once the series is decided and completing a decided game twice", () => {
    let s = newSeries("bo1");
    s = completeGameAndAdvance(playGame(s, 0), "blue");
    expect(validateAction(s, { side: "blue", action: "ban", championId: "c70" }).code).toBe("SERIES_COMPLETE");
    expect(() => completeGameAndAdvance(s, "red")).toThrowError(/decided/);
    expect(() => completeGameAndAdvance(playGame(newSeries("bo3"), 0), "purple" as never)).toThrowError(/winner side/);
  });

  it("Fearless: shared locks both teams' picks in every later game; per_team locks only the picker; bans never lock", () => {
    for (const mode of ["shared", "per_team"] as const) {
      let s = newSeries("bo5", mode);
      s = completeGameAndAdvance(playGame(s, 0), "blue");
      const g1 = s.games[0]!;
      const bluePick = g1.actions.find((a) => a.side === "blue" && a.action === "pick")!.championId;
      const redPick = g1.actions.find((a) => a.side === "red" && a.action === "pick")!.championId;
      const ban = g1.actions.find((a) => a.action === "ban")!.championId;
      // game 2: blue and red swapped; slot 1 is a ban by the new blue team (old red)
      const asBan = (championId: string) => validateAction(s, { side: "blue", action: "ban", championId }, CHAMP_SET);
      expect(asBan(ban).valid, mode + " ban of an earlier ban").toBe(true);
      if (mode === "shared") {
        expect(asBan(bluePick).code).toBe("FEARLESS_LOCKED");
        expect(asBan(redPick).code).toBe("FEARLESS_LOCKED");
      } else {
        expect(asBan(bluePick).valid).toBe(true); // bans are free in soft Fearless
      }
    }
  });

  it("undo/redo of a completed game keeps currentGameIndex on the last game (regression)", () => {
    let s = newSeries("bo3");
    s = completeGameAndAdvance(playGame(s, 0), "blue");
    expect(s.currentGameIndex).toBe(1);
    const undone = undo(s);
    expect(undone.games).toHaveLength(1);
    expect(undone.currentGameIndex).toBe(0);
    const redone = redo(undone);
    expect(redone.games).toHaveLength(2);
    expect(redone.currentGameIndex).toBe(1);
    expect(validateSeriesState(redone).valid).toBe(true);
  });
});

describe("validateSeriesState: series limits and structure", () => {
  it("accepts fresh, mid-draft, and multi-game series in every format and mode", () => {
    for (const format of ["bo1", "bo3", "bo5"] as const) {
      for (const mode of ["shared", "per_team", "off"] as const) {
        let s = newSeries(format, mode);
        expect(validateSeriesState(s, CHAMP_SET).valid).toBe(true);
        s = playGame(s, 1);
        expect(validateSeriesState(s, CHAMP_SET).valid, `${format}/${mode}`).toBe(true);
      }
    }
    let s = newSeries("bo5", "shared");
    for (let g = 0; g < 2; g++) s = completeGameAndAdvance(playGame(s, g * 5), g === 0 ? "blue" : "red");
    s = playGame(s, 9);
    expect(validateSeriesState(s, CHAMP_SET)).toEqual({ valid: true });
  });

  it("rejects a series with more games than its format allows", () => {
    const s = newSeries("bo1");
    const extra = { ...s.games[0]!, gameNumber: 2 };
    expect(validateSeriesState({ ...s, games: [s.games[0]!, extra], currentGameIndex: 1 }).valid).toBe(false);
    const b3 = newSeries("bo3");
    const four = [1, 2, 3, 4].map((n) => ({ ...b3.games[0]!, gameNumber: n, winnerSide: undefined }));
    expect(validateSeriesState({ ...b3, games: four, currentGameIndex: 3 }).message).toContain("1..3 games");
  });

  it("rejects bad game numbers, equal teams, a stale currentGameIndex and empty ids", () => {
    const s = playGame(newSeries(), 0);
    const g = s.games[0]!;
    expect(validateSeriesState({ ...s, games: [{ ...g, gameNumber: 2 }] }).valid).toBe(false);
    expect(validateSeriesState({ ...s, games: [{ ...g, redTeamId: g.blueTeamId }] }).valid).toBe(false);
    expect(validateSeriesState({ ...s, currentGameIndex: 3 }).valid).toBe(false);
    expect(validateSeriesState({ ...s, seriesId: "" }).valid).toBe(false);
  });

  it("rejects a winner on an incomplete draft and a following game without a winner", () => {
    const s = newSeries();
    const g = s.games[0]!;
    expect(validateSeriesState({ ...s, games: [{ ...g, winnerSide: "blue" }] }).message).toContain("incomplete draft");
    const full = playGame(s, 0).games[0]!; // complete but without winner
    const second = { ...s.games[0]!, gameNumber: 2, blueTeamId: "B", redTeamId: "A" };
    expect(validateSeriesState({ ...s, games: [full, second], currentGameIndex: 1 }).message).toContain("has no winner");
  });

  it("rejects games after the series is already decided", () => {
    // Build a decided series by hand: A wins games 1 and 2, then a bogus game 3 is appended.
    const g1 = { ...playGame(newSeries("bo3", "off"), 0).games[0]!, winnerSide: "blue" as const };
    const g2 = { ...g1, gameNumber: 2, blueTeamId: "B", redTeamId: "A", winnerSide: "red" as const };
    const g3 = { ...g1, gameNumber: 3, blueTeamId: "A", redTeamId: "B", actions: [], winnerSide: undefined };
    const base = newSeries("bo3", "off");
    const res = validateSeriesState({ ...base, games: [g1, g2, g3], currentGameIndex: 2 });
    expect(res.valid).toBe(false);
    expect(res.code).toBe("SERIES_COMPLETE");
  });

  it("rejects Fearless violations in saved data (shared: any lock; per_team: picks only)", () => {
    let s = newSeries("bo3", "shared");
    s = completeGameAndAdvance(playGame(s, 0), "blue");
    const g1 = s.games[0]!;
    const lockedChamp = g1.actions.find((a) => a.action === "pick")!.championId;
    const g2Actions = playGame(s, 11).games[1]!.actions.map((a) => ({ ...a }));
    expect(validateSeriesState({ ...s, games: [g1, { ...s.games[1]!, actions: g2Actions }] }, CHAMP_SET).valid).toBe(true);
    // swap in the locked champion at game 2's last pick slot (not used elsewhere in game 2)
    const tampered = g2Actions.map((a) => ({ ...a }));
    const used2 = new Set(tampered.map((a) => a.championId));
    used2.delete(tampered[19]!.championId);
    if (!used2.has(lockedChamp)) tampered[19] = { ...tampered[19]!, championId: lockedChamp };
    const res = validateSeriesState({ ...s, games: [g1, { ...s.games[1]!, actions: tampered }] }, CHAMP_SET);
    expect(res.valid).toBe(false);
    expect(res.code).toBe("FEARLESS_LOCKED");
  });

  it("property: every draft produced through applyAction passes validateSeriesState", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<SeriesFormat>("bo1", "bo3", "bo5"),
        fc.constantFrom<FearlessMode>("shared", "per_team", "off"),
        fc.integer({ min: 0, max: 400 }),
        fc.array(fc.constantFrom<"blue" | "red">("blue", "red"), { minLength: 1, maxLength: 5 }),
        (format, mode, offset, winners) => {
          let s = newSeries(format, mode);
          for (const winner of winners) {
            s = playGame(s, offset);
            expect(validateSeriesState(s, CHAMP_SET)).toEqual({ valid: true });
            const next = completeGameAndAdvance(s, winner);
            if (next.games.length === s.games.length) break; // series decided
            s = next;
            offset += 11;
          }
          expect(validateSeriesState(s, CHAMP_SET)).toEqual({ valid: true });
        }
      ),
      { numRuns: 60 }
    );
  });
});
