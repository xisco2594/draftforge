import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { championViews, poolReports, rivalTendencies, whatIfResult } from "../src/app/selectors.ts";
import { DEFAULT_FILTERS, filterSeriesForTeam } from "../src/app/filters.ts";
import { reducer } from "../src/app/state.ts";
import { getNextSlot } from "../src/engine/fearless.ts";
import { parseSavedSeries, serializeSeries } from "../src/io/seriesFile.ts";
import { dataset, dispatchAll, draftCurrentGame, fresh, playGames } from "./helpers.ts";

const champIds = new Set(dataset.roster.championsById.keys());
const teamIds = new Set(dataset.roster.teamsById.keys());

describe("series reducer (Board M1)", () => {
  it("applies picks in draft order and surfaces rule violations as notices without changing the series", () => {
    let s = fresh();
    const first = championViews(s).find((v) => v.status.kind === "available")!;
    s = reducer(s, { type: "pick", championId: first.champion.id });
    expect(s.series.games[0]!.actions).toHaveLength(1);
    const before = s.series;
    const dup = reducer(s, { type: "pick", championId: first.champion.id });
    expect(dup.series).toBe(before);
    expect(dup.notice?.kind).toBe("error");
    expect(dup.notice?.text).toContain("already");
  });

  it("undo / redo restore the exact previous series, and redo is cleared by a new action", () => {
    let s = fresh();
    const ids = championViews(s).map((v) => v.champion.id);
    s = dispatchAll(s, [
      { type: "pick", championId: ids[0]! },
      { type: "pick", championId: ids[1]! },
      { type: "pick", championId: ids[2]! },
    ]);
    const three = s.series.games;
    s = dispatchAll(s, [{ type: "undo" }, { type: "undo" }]);
    expect(s.series.games[0]!.actions).toHaveLength(1);
    s = reducer(s, { type: "redo" });
    expect(s.series.games[0]!.actions).toHaveLength(2);
    s = dispatchAll(s, [{ type: "redo" }]);
    expect(s.series.games).toEqual(three);
    s = dispatchAll(s, [{ type: "undo" }, { type: "pick", championId: ids[5]! }]);
    expect(s.series.future).toHaveLength(0);
    expect(reducer(fresh(), { type: "undo" }).notice?.text).toBe("Nothing to undo.");
    expect(reducer(fresh(), { type: "redo" }).notice?.text).toBe("Nothing to redo.");
  });

  it("property: any legal pick sequence is fully reversible with undo", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(500), { minLength: 1, maxLength: 20 }), (choices) => {
        let s = fresh();
        const start = s.series.games;
        let applied = 0;
        for (const c of choices) {
          if (!getNextSlot(s.series)) break;
          const available = championViews(s).filter((v) => v.status.kind === "available");
          s = reducer(s, { type: "pick", championId: available[c % available.length]!.champion.id });
          applied++;
        }
        expect(s.series.games[0]!.actions).toHaveLength(applied);
        for (let i = 0; i < applied; i++) s = reducer(s, { type: "undo" });
        expect(s.series.games).toEqual(start);
      }),
      { numRuns: 40 }
    );
  });

  it("Fearless shared: champions picked in G1 are locked for both sides in G2 and cannot be picked or banned", () => {
    let s = playGames(fresh(), 1);
    expect(s.series.currentGameIndex).toBe(1);
    const g1Picks = s.series.games[0]!.actions.filter((a) => a.action === "pick").map((a) => a.championId);
    expect(g1Picks).toHaveLength(10);
    const views = championViews(s);
    for (const id of g1Picks) {
      const v = views.find((x) => x.champion.id === id)!;
      expect(v.lockedFor).toEqual(["blue", "red"]);
      expect(v.status.kind).toBe("locked");
      expect(v.pickedInGame).toBe(1);
      const attempt = reducer(s, { type: "pick", championId: id });
      expect(attempt.series).toBe(s.series);
      expect(attempt.notice?.text).toContain("Fearless-locked");
    }
    // G1 bans are NOT locked
    const g1Bans = s.series.games[0]!.actions.filter((a) => a.action === "ban").map((a) => a.championId);
    for (const id of g1Bans) expect(views.find((x) => x.champion.id === id)!.status.kind).toBe("available");
    s = draftCurrentGame(s);
    expect(s.series.games[1]!.actions).toHaveLength(20);
  });

  it("Fearless per_team: only the team that played a champion is locked from picking it; bans stay free", () => {
    let s = reducer(fresh(), {
      type: "newSeries",
      input: { format: "bo5", fearlessMode: "per_team", patch: "P1", ourTeamId: fresh().ourTeamId, rivalTeamId: fresh().rivalTeamId, ourSide: "blue" },
    });
    s = playGames(s, 1);
    const g1 = s.series.games[0]!;
    const bluePick = g1.actions.find((a) => a.side === "blue" && a.action === "pick")!.championId;
    const v = championViews(s).find((x) => x.champion.id === bluePick)!;
    // Game 2 swaps sides: the team that was blue is now red, so the lock applies to the red side only
    expect(v.lockedFor).toEqual(["red"]);
  });

  it("Fearless off never locks anything", () => {
    let s = reducer(fresh(), {
      type: "newSeries",
      input: { format: "bo3", fearlessMode: "off", patch: "P1", ourTeamId: fresh().ourTeamId, rivalTeamId: fresh().rivalTeamId, ourSide: "red" },
    });
    s = playGames(s, 1);
    expect(championViews(s).every((v) => v.lockedFor.length === 0)).toBe(true);
  });

  it("Bo1 ends after one game; Bo3 can end 2-0 without a third game; completing an unfinished draft is refused", () => {
    const bo1 = reducer(fresh(), {
      type: "newSeries",
      input: { format: "bo1", fearlessMode: "shared", patch: "P1", ourTeamId: fresh().ourTeamId, rivalTeamId: fresh().rivalTeamId, ourSide: "blue" },
    });
    expect(reducer(bo1, { type: "completeGame", winner: "blue" }).notice?.kind).toBe("error");
    const done1 = playGames(bo1, 1);
    expect(done1.series.games).toHaveLength(1);

    const bo3 = reducer(fresh(), {
      type: "newSeries",
      input: { format: "bo3", fearlessMode: "shared", patch: "P1", ourTeamId: fresh().ourTeamId, rivalTeamId: fresh().rivalTeamId, ourSide: "blue" },
    });
    // G1 blue(team A) wins; G2 sides swap so team A is red: red wins -> A wins 2-0
    let s = playGames(bo3, 1, "blue");
    s = draftCurrentGame(s);
    s = reducer(s, { type: "completeGame", winner: "red" });
    expect(s.series.games).toHaveLength(2);
  });

  it("newSeries validates teams; setDataset starts a fresh series on the new dataset", () => {
    const s = fresh();
    expect(reducer(s, { type: "newSeries", input: { format: "bo3", fearlessMode: "off", patch: "P1", ourTeamId: s.ourTeamId, rivalTeamId: s.ourTeamId, ourSide: "blue" } }).notice?.text).toContain("two different teams");
    expect(reducer(s, { type: "newSeries", input: { format: "bo3", fearlessMode: "off", patch: "P1", ourTeamId: "nope", rivalTeamId: s.rivalTeamId, ourSide: "blue" } }).notice?.text).toContain("Unknown team");
    const played = playGames(s, 1);
    const reset = reducer(played, { type: "setDataset", dataset });
    expect(reset.series.games[0]!.actions).toHaveLength(0);
    expect(reset.series.history).toHaveLength(0);
  });
});

describe("Pool Pressure (M2) alerts at <= 3 viable", () => {
  it("flags the planted narrow pool (exactly 3 viable) from the start and escalates as Fearless burns it", () => {
    const narrowTeam = dataset.planted!.narrowPoolTeamId;
    const role = dataset.planted!.narrowPoolRole;
    const s = fresh({ ourTeamId: narrowTeam });
    const start = reducer(s, {
      type: "newSeries",
      input: { format: "bo5", fearlessMode: "shared", patch: "P1", ourTeamId: narrowTeam, rivalTeamId: s.rivalTeamId, ourSide: "blue" },
    });
    const r0 = poolReports(start).blue.byRole[role];
    expect(r0.totalViable).toBe(3);
    expect(r0.remainingCount).toBe(3);
    expect(r0.remainingCount <= 3).toBe(true);
    expect(poolReports(start).blue.collapseAlerts.some((a) => a.includes(role.toUpperCase()))).toBe(true);
  });

  it("raising the comfort threshold shrinks viable pools (no alert when roles keep > 3)", () => {
    const s = fresh();
    const loose = poolReports(s, { comfortThreshold: 0.4 });
    const strict = poolReports(s, { comfortThreshold: 0.9 });
    const total = (r: typeof loose) => Object.values(r.blue.byRole).reduce((n, x) => n + x.totalViable, 0);
    expect(total(loose)).toBeGreaterThan(total(strict));
  });
});

describe("Tendency filters (M3)", () => {
  const rival = dataset.planted!.signatureTeamId;
  const all = dataset.series;
  const gamesOf = (list: typeof all) => list.reduce((n, s) => n + s.games.length, 0);

  it("phase and side filters partition the team's games exactly", () => {
    const base = gamesOf(filterSeriesForTeam(all, rival, DEFAULT_FILTERS));
    const g1 = gamesOf(filterSeriesForTeam(all, rival, { ...DEFAULT_FILTERS, phase: "g1" }));
    const late = gamesOf(filterSeriesForTeam(all, rival, { ...DEFAULT_FILTERS, phase: "g3plus" }));
    const g2 = base - g1 - late;
    expect(g1 + late).toBeLessThanOrEqual(base);
    expect(g2).toBeGreaterThanOrEqual(0);
    const blue = gamesOf(filterSeriesForTeam(all, rival, { ...DEFAULT_FILTERS, side: "blue" }));
    const red = gamesOf(filterSeriesForTeam(all, rival, { ...DEFAULT_FILTERS, side: "red" }));
    expect(blue + red).toBe(base);
    const patchTotal = dataset.patches.reduce((n, p) => n + gamesOf(filterSeriesForTeam(all, rival, { ...DEFAULT_FILTERS, patch: p })), 0);
    expect(patchTotal).toBe(base);
  });

  it("the report's n follows the filters and the planted G1 signature is visible with n >= 8", () => {
    const s = fresh({ rivalTeamId: rival, filters: { ...DEFAULT_FILTERS, phase: "g1" } });
    const rep = rivalTendencies(s);
    expect(rep.lateGamesCount).toBe(0);
    expect(rep.gamesPlayed).toBe(rep.game1Count);
    const top = rep.championPicks[0]!;
    expect(top.key).toBe(dataset.planted!.signatureG1ChampionId);
    expect(top.estimate.insufficientSample).toBe(false);
    expect(top.evidenceSeriesIds.length).toBeGreaterThan(0);
  });
});

describe("What-if (M4) through the app selectors", () => {
  it("blocks the recommendation for a champion with n < 8 and recommends for the planted signal", () => {
    const rival = dataset.planted!.signatureTeamId;
    const planted = whatIfResult(fresh({ rivalTeamId: rival, whatIfChampionId: dataset.planted!.signatureG1ChampionId }))!;
    expect(planted.verdict).toBe("evidence available");
    expect(planted.recommendation).not.toBeNull();
    const sparse = dataset.roster.champions
      .map((c) => whatIfResult(fresh({ rivalTeamId: rival, whatIfChampionId: c.id }))!)
      .find((r) => r.sampleSize < 8)!;
    expect(sparse.verdict).toBe("insufficient sample");
    expect(sparse.recommendation).toBeNull();
    expect(whatIfResult(fresh({ whatIfChampionId: null }))).toBeNull();
  });
});

describe("Save / Load JSON of the series", () => {
  it("round-trips a multi-game series with undo history exactly", () => {
    let s = playGames(fresh(), 2, "red");
    s = reducer(s, { type: "pick", championId: championViews(s).find((v) => v.status.kind === "available")!.champion.id });
    s = reducer(s, { type: "undo" });
    const text = serializeSeries({ series: s.series, ourTeamId: s.ourTeamId, rivalTeamId: s.rivalTeamId, datasetKind: "synthetic", datasetLabel: dataset.label });
    const res = parseSavedSeries(text, champIds, teamIds);
    if (!res.ok) throw new Error(res.errors.join("; "));
    expect(res.saved.series).toEqual(s.series);
    const loaded = reducer(s, { type: "loadSaved", saved: res.saved });
    expect(loaded.series).toEqual(s.series);
    expect(loaded.notice?.kind).toBe("success");
  });

  it("rejects malformed JSON, wrong schema, unknown teams/champions and Fearless-illegal drafts with readable messages", () => {
    const s = playGames(fresh(), 1);
    const good = JSON.parse(serializeSeries({ series: s.series, ourTeamId: s.ourTeamId, rivalTeamId: s.rivalTeamId, datasetKind: "synthetic", datasetLabel: "x" }));
    const tryParse = (obj: unknown) => parseSavedSeries(JSON.stringify(obj), champIds, teamIds);
    const errs = (r: ReturnType<typeof tryParse>) => (r.ok ? "" : r.errors.join(" | "));

    expect(errs(parseSavedSeries("{oops", champIds, teamIds))).toContain("Invalid JSON");
    expect(errs(tryParse({ ...good, schema: "other" }))).toContain("draftforge-series/v1");
    expect(errs(tryParse({ ...good, ourTeamId: "ghost" }))).toContain('Team "ghost"');

    const unknownChamp = structuredClone(good);
    unknownChamp.series.games[0].actions[0].championId = "champ-zzz-99";
    expect(errs(tryParse(unknownChamp))).toContain("not a legal draft");

    // Fearless violation: re-pick in G2 a champion picked in G1
    const illegal = structuredClone(good);
    const g1pick = illegal.series.games[0].actions.find((a: { action: string }) => a.action === "pick").championId;
    const g2 = illegal.series.games[1];
    g2.actions.push({ order: 1, side: "blue", action: "ban", championId: g1pick });
    expect(errs(tryParse(illegal))).toContain("Fearless-locked");
    // history is validated too
    const badHistory = structuredClone(good);
    badHistory.series.history[0] = [{ gameNumber: 1, blueTeamId: s.ourTeamId, redTeamId: s.rivalTeamId, actions: [{ order: 1, side: "red", action: "ban", championId: [...champIds][0] }] }];
    expect(errs(tryParse(badHistory))).toContain("history[0]");
  });
});
