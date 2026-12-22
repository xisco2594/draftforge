import { describe, expect, it } from "vitest";
import { datasetToDfV1Json, parseDfV1, type ImportResult } from "../src/io/dfv1.ts";
import { dataset } from "./helpers.ts";

type Doc = { schema?: unknown; fearless_mode?: unknown; rows?: unknown; champions?: unknown };
const base = (): Doc & { rows: Record<string, unknown>[] } => JSON.parse(datasetToDfV1Json(dataset, 3));
const run = (doc: unknown): ImportResult => parseDfV1(JSON.stringify(doc), { fearlessMode: "shared" });
const messages = (r: ImportResult): string[] => (r.ok ? [] : r.issues.map((i) => `${i.where}: ${i.message}`));

describe("DF v1 import contract (zod 4: the messages are part of the product)", () => {
  it("accepts the untouched export", () => {
    expect(run(base()).ok).toBe(true);
  });

  it("rows missing / not an array", () => {
    const d = base();
    delete (d as Doc).rows;
    expect(messages(run(d))).toEqual(["file: rows is required"]);
    expect(messages(run({ ...base(), rows: "nope" }))).toEqual(["file: rows must be an array"]);
  });

  it("wrong schema id and wrong fearless_mode", () => {
    expect(messages(run({ ...base(), schema: "other/v9" })).join("|")).toContain('schema must be "draftforge/v1"');
    expect(messages(run({ ...base(), fearless_mode: "hard" })).join("|")).toContain("fearless_mode must be shared, per_team or off");
  });

  it.each([
    ["side", "green", "side must be blue or red"],
    ["action", "skip", "action must be ban or pick"],
    ["winner_side", "draw", "winner_side must be blue, red or empty"],
    ["role", "tank", "role must be top, jungle, mid, bot, support or empty"],
  ])("row field %s=%j is rejected with its own message", (field, value, expected) => {
    const d = base();
    d.rows[0]![field] = value;
    const msgs = messages(run(d));
    expect(msgs.some((m) => m.startsWith("row 1:") && m.includes(expected))).toBe(true);
  });

  it("empty winner_side / role are fine (optional)", () => {
    const d = base();
    for (const r of d.rows) r.winner_side = ""; // the game header must be identical on every row
    d.rows[0]!.role = null;
    expect(messages(run(d))).toEqual([]);
  });

  it.each([
    ["champion", undefined, "champion is required"],
    ["champion", null, "champion must be text"],
    ["champion", 42, "champion must be text"],
    ["champion", "   ", "champion must not be empty"],
    ["series_id", "", "series_id must not be empty"],
  ])("text field %s=%j -> %s", (field, value, expected) => {
    const d = base();
    if (value === undefined) delete d.rows[0]![field];
    else d.rows[0]![field] = value;
    expect(messages(run(d)).some((m) => m.startsWith("row 1:") && m.includes(expected))).toBe(true);
  });

  it.each([
    ["2", true],
    [2, true],
    [" 3 ", true],
    ["2.0", true],
    ["0x10", false],
    ["1e0", false],
    ["Infinity", false],
    ["1.5", false],
    ["1.00000000000000001", false],
    ["abc", false],
    ["", false],
    [0, false],
    [6, false],
    [null, false],
  ])("game_no=%j is %s", (value, ok) => {
    const d = base();
    // keep the cross-row rules satisfied: only check the field-level verdict
    d.rows[0]!.game_no = value;
    const msgs = messages(run(d));
    const fieldProblem = msgs.some((m) => m.startsWith("row 1:") && m.includes("game_no"));
    expect(fieldProblem).toBe(!ok);
  });

  it("reports every problem up to a cap and says how many were hidden", () => {
    const d = base();
    d.rows = Array.from({ length: 100 }, () => ({ ...d.rows[0], side: "green" }));
    const r = run(d);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.length).toBeLessThanOrEqual(40);
    expect(r.issues.length + r.hiddenIssueCount).toBeGreaterThanOrEqual(100);
  });
});
