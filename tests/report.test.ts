import { describe, expect, it } from "vitest";
import { createInitialState } from "../src/app/state.ts";
import { RIOT_LEGAL_NOTICE } from "../src/legal.ts";
import { parseDfV1 } from "../src/io/dfv1.ts";
import { buildReportModel, escapeHtml, reportToHtml, reportToJson, reportToMarkdown } from "../src/report/matchPrep.ts";
import { dataset, fresh, playGames } from "./helpers.ts";

const NOW = "2026-12-21 20:00 UTC";

describe("Match-Prep Report (M6)", () => {
  const state = playGames(fresh({ whatIfChampionId: dataset.planted!.signatureG1ChampionId }), 1);
  const model = buildReportModel(state, NOW);
  const md = reportToMarkdown(model);
  const html = reportToHtml(model);
  const json = reportToJson(model);

  it("carries n, Wilson intervals and evidence series ids for each claim", () => {
    expect(md).toContain("# Match-Prep Report:");
    expect(md).toMatch(/\(n=\d+, 95% Wilson \[\d+\.\d%, \d+\.\d%\]\)/);
    expect(md).toMatch(/sim-\d{4}/); // evidence ids
    expect(md).toContain("## 2. Pool pressure");
    expect(md).toContain("## 3. Rival tendencies");
    expect(md).toContain("## 5. What if we ban");
    expect(md).toContain("Model on synthetic data");
    expect(md).toContain("Pool pressure"); // draft edge factor
    expect(md).toContain("Opponent tendency");
    expect(md).toContain(NOW);
  });

  it("includes the official Riot notice in all three formats", () => {
    expect(md).toContain(RIOT_LEGAL_NOTICE);
    expect(html).toContain(escapeHtml(RIOT_LEGAL_NOTICE));
    expect(JSON.parse(json).legal).toBe(RIOT_LEGAL_NOTICE);
  });

  it("produces a self-contained printable HTML document with print CSS and no external resources", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("@media print");
    expect(html).not.toMatch(/<script|<link|<img|src=|https?:\/\//i);
    expect((html.match(/<table>/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it("JSON export is valid, versioned and matches the model", () => {
    const parsed = JSON.parse(json);
    expect(parsed.schema).toBe("draftforge-report/v1");
    expect(parsed.sections.length).toBe(model.sections.length);
  });

  it("states 'insufficient sample' and omits the pivot table when the what-if sample is too small", () => {
    const rival = fresh().rivalTeamId;
    const sparse = dataset.roster.champions.find((c) => {
      const s = fresh({ rivalTeamId: rival, whatIfChampionId: c.id });
      return reportToMarkdown(buildReportModel(s, NOW)).includes("Verdict: insufficient sample");
    })!;
    const text = reportToMarkdown(buildReportModel(fresh({ rivalTeamId: rival, whatIfChampionId: sparse.id }), NOW));
    expect(text).toContain("No historical recommendation is made.");
    expect(text).not.toContain("Pivot pick in G1-G2");
  });

  it("escapes hostile names from imported data in HTML and protects Markdown tables", () => {
    const evil = '<script>alert(1)</script>';
    const csv = [
      "series_id,game_no,patch,blue_team,red_team,winner_side,order,side,action,champion,role",
      `s1,1,P1,${evil},Bravo | Co,blue,1,blue,ban,Axe,`,
      `s1,1,P1,${evil},Bravo | Co,blue,7,blue,pick,"Bolt <b>x</b>",top`,
    ].join("\n");
    const res = parseDfV1(csv);
    if (!res.ok) throw new Error(JSON.stringify(res.issues));
    const s = createInitialState(res.dataset);
    const m = buildReportModel(s, NOW);
    const h = reportToHtml(m);
    expect(h).not.toContain("<script>");
    expect(h).not.toContain("<b>x</b>");
    expect(h).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    const text = reportToMarkdown(m);
    expect(text).toContain("Bravo \\| Co");
  });
});
