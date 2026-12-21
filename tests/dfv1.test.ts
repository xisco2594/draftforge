import { describe, expect, it } from "vitest";
import { buildSyntheticActiveDataset } from "../src/app/dataset.ts";
import {
  DF_V1_COLUMNS,
  datasetToDfV1Csv,
  datasetToDfV1Json,
  parseDfV1,
  type ImportResult,
} from "../src/io/dfv1.ts";

const synthetic = buildSyntheticActiveDataset(30);

function expectOk(res: ImportResult) {
  if (!res.ok) throw new Error("expected ok but got issues: " + JSON.stringify(res.issues));
  return res;
}
function expectFail(res: ImportResult) {
  if (res.ok) throw new Error("expected failure but import succeeded");
  return res;
}

const HEADER = DF_V1_COLUMNS.join(",");
const csvOf = (...lines: string[]) => [HEADER, ...lines].join("\n");

describe("DF v1 importer (zod validation)", () => {
  it("round-trips the synthetic dataset through JSON and CSV without losing a single action", () => {
    for (const text of [datasetToDfV1Json(synthetic), datasetToDfV1Csv(synthetic)]) {
      const res = expectOk(parseDfV1(text));
      expect(res.dataset.kind).toBe("imported");
      expect(res.dataset.series).toHaveLength(synthetic.series.length);
      const name = (ds: typeof synthetic, id: string) => ds.roster.championsById.get(id)!.name;
      const tname = (ds: typeof synthetic, id: string) => ds.roster.teamsById.get(id)!.name;
      for (let i = 0; i < synthetic.series.length; i++) {
        const a = synthetic.series[i]!;
        const b = res.dataset.series.find((s) => s.seriesId === a.seriesId)!;
        expect(b.patch).toBe(a.patch);
        expect(b.games).toHaveLength(a.games.length);
        a.games.forEach((g, gi) => {
          const h = b.games[gi]!;
          expect(tname(res.dataset, h.blueTeamId)).toBe(tname(synthetic, g.blueTeamId));
          expect(h.winnerSide).toBe(g.winnerSide);
          expect(h.actions.map((x) => [x.order, x.side, x.action, name(res.dataset, x.championId)])).toEqual(
            g.actions.map((x) => [x.order, x.side, x.action, name(synthetic, x.championId)])
          );
        });
      }
    }
  });

  it("accepts a minimal valid CSV and derives teams, champions and pools", () => {
    const res = expectOk(
      parseDfV1(
        csvOf(
          "s1,1,14.1,Alpha,Bravo,blue,1,blue,ban,Axe,",
          "s1,1,14.1,Alpha,Bravo,blue,7,blue,pick,Bolt,top",
          "s1,1,14.1,Alpha,Bravo,blue,8,red,pick,Cinder,mid"
        )
      )
    );
    expect(res.stats).toEqual({ rows: 3, series: 1, games: 1, teams: 2, champions: 3 });
    expect(res.dataset.patches).toEqual(["14.1"]);
    const alpha = res.dataset.roster.teams.find((t) => t.name === "Alpha")!;
    expect(alpha.players.top.pool).toHaveLength(1);
    expect(alpha.players.top.pool[0]!.comfort).toBe(1);
  });

  it("reports readable line-by-line errors for schema problems (never throws)", () => {
    const res = expectFail(
      parseDfV1(
        csvOf(
          "s1,1,P1,Alpha,Bravo,blue,1,green,ban,Axe,",
          "s1,x,P1,Alpha,Bravo,blue,2,red,steal,Bolt,",
          "s1,1,P1,Alpha,Bravo,blue,99,blue,pick,Cinder,wizard"
        )
      )
    );
    const text = res.issues.map((i) => `${i.where}: ${i.message}`).join("\n");
    expect(text).toContain("line 2: side must be blue or red");
    expect(text).toContain("line 3: game_no must be a whole number");
    expect(text).toContain("line 3: action must be ban or pick");
    expect(text).toContain("line 4: order must be between 1 and 20");
    expect(text).toContain("line 4: role must be top, jungle, mid, bot, support or empty");
  });

  it("rejects duplicates, repeated champions, inconsistent headers and game gaps", () => {
    const res = expectFail(
      parseDfV1(
        csvOf(
          "s1,1,P1,Alpha,Bravo,blue,1,blue,ban,Axe,",
          "s1,1,P1,Alpha,Bravo,blue,1,red,ban,Bolt,",
          "s1,1,P1,Alpha,Bravo,blue,2,red,ban,Axe,",
          "s1,1,P2,Alpha,Bravo,blue,3,blue,ban,Cinder,",
          "s1,3,P1,Alpha,Bravo,blue,1,blue,ban,Dusk,"
        )
      )
    );
    const text = res.issues.map((i) => `${i.where}: ${i.message}`).join("\n");
    expect(text).toContain("Duplicate row");
    expect(text).toContain('Champion "Axe" is repeated');
    expect(text).toContain("Inconsistent game header");
    expect(text).toContain('has game 3 but no rows for game 2');
  });

  it("detects Fearless violations for shared and per_team modes, and honours off", () => {
    const rows = [
      "s1,1,P1,Alpha,Bravo,blue,7,blue,pick,Axe,top",
      "s1,2,P1,Bravo,Alpha,blue,7,blue,pick,Axe,top",
    ];
    const shared = expectFail(parseDfV1(csvOf(...rows), { fearlessMode: "shared" }));
    expect(shared.issues[0]!.message).toContain("Fearless violation (shared)");
    expect(shared.issues[0]!.where).toBe("line 3");
    // per_team: in game 2 Bravo (blue side) picks Axe, which only Alpha picked in game 1 -> allowed
    expectOk(parseDfV1(csvOf(...rows), { fearlessMode: "per_team" }));
    // per_team: Alpha re-picks its own Axe -> violation
    const same = expectFail(
      parseDfV1(
        csvOf("s1,1,P1,Alpha,Bravo,blue,7,blue,pick,Axe,top", "s1,2,P1,Alpha,Bravo,blue,7,blue,pick,Axe,top"),
        { fearlessMode: "per_team" }
      )
    );
    expect(same.issues[0]!.message).toContain("Fearless violation (per_team)");
    expectOk(parseDfV1(csvOf(...rows), { fearlessMode: "off" }));
  });

  it("validates JSON documents (schema id, fearless_mode, champions) with readable messages", () => {
    expect(expectFail(parseDfV1("{ not json")).issues[0]!.message).toContain("Invalid JSON");
    expect(expectFail(parseDfV1("{}")).issues[0]!.message).toContain("rows");
    expect(expectFail(parseDfV1('{"schema":"other/v9","rows":[]}')).issues[0]!.message).toContain("draftforge/v1");
    expect(expectFail(parseDfV1('{"fearless_mode":"hard","rows":[]}')).issues[0]!.message).toContain("fearless_mode");
    const bad = expectFail(parseDfV1(JSON.stringify({ rows: [{ series_id: "s1" }] })));
    expect(bad.issues.some((i) => i.where === "row 1" && i.message.includes("game_no"))).toBe(true);
    const arch = expectFail(
      parseDfV1(
        JSON.stringify({
          champions: [{ name: "Axe", archetypes: ["wizardry"] }],
          rows: [{ series_id: "s", game_no: 1, patch: "P1", blue_team: "A", red_team: "B", order: 1, side: "blue", action: "ban", champion: "Axe" }],
        })
      )
    );
    expect(arch.issues[0]!.message).toContain('unknown archetype "wizardry"');
    // Bare array of rows is accepted and numbers may be real JSON numbers
    expectOk(
      parseDfV1(
        JSON.stringify([{ series_id: "s", game_no: 1, patch: "P1", blue_team: "A", red_team: "B", order: 1, side: "blue", action: "ban", champion: "Axe" }])
      )
    );
  });

  it("handles empty input, a header-only CSV, missing columns and quoted CSV fields", () => {
    expect(expectFail(parseDfV1("   ")).issues[0]!.message).toContain("empty");
    expect(expectFail(parseDfV1(HEADER)).issues[0]!.message).toContain("No draft rows");
    expect(expectFail(parseDfV1("series_id,game_no\ns1,1")).issues[0]!.message).toContain("Missing required column");
    const res = expectOk(
      parseDfV1(csvOf('s1,1,P1,"Alpha, Inc.","Bravo ""B""",blue,1,blue,ban,Axe,'))
    );
    expect(res.dataset.roster.teams.map((t) => t.name).sort()).toEqual(['Alpha, Inc.', 'Bravo "B"']);
  });

  it("caps the number of reported issues but says how many were hidden", () => {
    const lines = Array.from({ length: 100 }, (_, i) => `s1,1,P1,A,B,blue,${(i % 20) + 1},green,ban,C${i},`);
    const res = expectFail(parseDfV1(csvOf(...lines)));
    expect(res.issues.length).toBe(40);
    expect(res.hiddenIssueCount).toBeGreaterThan(0);
  });
});
