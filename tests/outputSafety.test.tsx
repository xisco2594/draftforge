// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { datasetToDfV1Csv, datasetToDfV1Json, parseDfV1 } from "../src/io/dfv1.ts";
import { csvEscape, csvUnneutralize, parseCsv } from "../src/io/csv.ts";
import { buildReportModel, reportToHtml } from "../src/report/matchPrep.ts";
import { createInitialState } from "../src/app/state.ts";
import { renderChampionGlyphSvg } from "../src/synth/index.ts";
import { dataset } from "./helpers.ts";

const EVIL = '"><script>alert(1)</script><img src=x onerror=alert(1)>&\'';

function offenders(root: ParentNode): string[] {
  const bad: string[] = [];
  for (const el of Array.from(root.querySelectorAll("*"))) {
    if (["script", "img", "iframe", "object", "embed", "link", "style", "foreignobject"].includes(el.tagName.toLowerCase())) bad.push(`<${el.tagName}>`);
    for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name) || /^(href|src|xlink:href)$/i.test(a.name)) bad.push(`${el.tagName}[${a.name}]`);
  }
  return bad;
}

describe("hostile imported text cannot become markup", () => {
  it("champion glyph SVG: the name only ever appears as text / attribute value", () => {
    const svg = renderChampionGlyphSvg({ id: EVIL, name: EVIL, primaryRole: "top" }, 40);
    const doc = new DOMParser().parseFromString(svg, "text/html");
    expect(offenders(doc.body)).toEqual([]);
    expect(doc.querySelector("svg")?.getAttribute("aria-label")).toContain("<script>alert(1)</script>");
    expect(doc.querySelectorAll("svg *").length).toBeLessThan(40);
  });

  it("printable HTML report: team and champion names from an imported dataset are escaped", () => {
    const base = JSON.parse(datasetToDfV1Json(dataset, 6));
    const row = base.rows.find((r: { action: string }) => r.action === "pick");
    const team = (row.side === "blue" ? row.blue_team : row.red_team) as string;
    const champ = row.champion as string;
    const EVIL_TEAM = `Team ${EVIL}`;
    const EVIL_CHAMP = `Champ ${EVIL}`;
    for (const r of base.rows) {
      if (r.blue_team === team) r.blue_team = EVIL_TEAM;
      if (r.red_team === team) r.red_team = EVIL_TEAM;
      if (r.champion === champ) r.champion = EVIL_CHAMP;
    }
    for (const c of base.champions ?? []) if (c.name === champ) c.name = EVIL_CHAMP;
    const res = parseDfV1(JSON.stringify(base), { fearlessMode: "shared" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const evilTeamId = [...res.dataset.roster.teamsById.values()].find((t) => t.name === EVIL_TEAM)!.id;
    const evilChampId = [...res.dataset.roster.championsById.values()].find((c) => c.name === EVIL_CHAMP)!.id;
    const start = createInitialState(res.dataset);
    // the hostile team is the rival (tendencies section) and the hostile champion is the what-if ban (its heading)
    const state = { ...start, rivalTeamId: evilTeamId, ourTeamId: start.ourTeamId === evilTeamId ? start.rivalTeamId : start.ourTeamId, whatIfChampionId: evilChampId };
    const html = reportToHtml(buildReportModel(state, "2026-12-22 00:00 UTC"));
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(offenders(parsed.body)).toEqual([]);
    // the hostile text reached the report and survives as plain text
    const text = parsed.body.textContent ?? "";
    expect(text.includes(EVIL_TEAM)).toBe(true);
    expect(text.includes(EVIL_CHAMP)).toBe(true);
    expect(html).not.toContain("<script>alert(1)");
  });

  it("rendered Match-Prep preview keeps hostile imported names as text and is a named region", () => {
    const base = JSON.parse(datasetToDfV1Json(dataset, 6));
    const row = base.rows.find((r: { action: string }) => r.action === "pick");
    const team = (row.side === "blue" ? row.blue_team : row.red_team) as string;
    const champ = row.champion as string;
    const EVIL_TEAM = `Team ${EVIL}`;
    const EVIL_CHAMP = `Champ ${EVIL}`;
    for (const r of base.rows) {
      if (r.blue_team === team) r.blue_team = EVIL_TEAM;
      if (r.red_team === team) r.red_team = EVIL_TEAM;
      if (r.champion === champ) r.champion = EVIL_CHAMP;
    }
    for (const c of base.champions ?? []) if (c.name === champ) c.name = EVIL_CHAMP;
    const res = parseDfV1(JSON.stringify(base), { fearlessMode: "shared" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const evilTeamId = [...res.dataset.roster.teamsById.values()].find((t) => t.name === EVIL_TEAM)!.id;
    const evilChampId = [...res.dataset.roster.championsById.values()].find((c) => c.name === EVIL_CHAMP)!.id;
    const start = createInitialState(res.dataset);
    const state = { ...start, rivalTeamId: evilTeamId, ourTeamId: start.ourTeamId === evilTeamId ? start.rivalTeamId : start.ourTeamId, whatIfChampionId: evilChampId };
    const markup = renderToStaticMarkup(<App initialState={state} route="report" />);
    const parsed = new DOMParser().parseFromString(markup, "text/html");
    const preview = parsed.querySelector('[data-testid="report-preview"]');
    expect(preview).toBeTruthy();
    expect(preview?.getAttribute("role")).toBe("region");
    expect(preview?.getAttribute("aria-label")).toBe("Report preview");
    expect(offenders(preview!)).toEqual([]);
    const text = preview?.textContent ?? "";
    expect(text.includes(EVIL_TEAM)).toBe(true);
    expect(text.includes(EVIL_CHAMP)).toBe(true);
    expect(markup).not.toContain("<script>alert(1)");
  });
});

describe("CSV export is spreadsheet-safe and still round-trips", () => {
  it("prefixes formula-looking text with a quote and quotes fields when needed", () => {
    expect(csvEscape("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvEscape("+1")).toBe("'+1");
    expect(csvEscape("-x")).toBe("'-x");
    expect(csvEscape("@cmd")).toBe("'@cmd");
    expect(csvEscape("=a,b")).toBe('"\'=a,b"');
    expect(csvEscape("Team Alpha")).toBe("Team Alpha");
    expect(csvUnneutralize("'=SUM(A1)")).toBe("=SUM(A1)");
    expect(csvUnneutralize("'quoted")).toBe("'quoted");
  });

  it.each(["=Alpha", "'=Alpha", "''=Alpha", "'+1", "'", "''x", "'Tis", "plain", "-5", "@x", "\tTab", "O'Neil"])("encode/decode is lossless for %j", (value) => {
    expect(csvUnneutralize(csvEscape(value).replace(/^"(.*)"$/s, "$1").replace(/""/g, '"'))).toBe(value);
  });

  it("a dataset with =-prefixed names exports no formula cell and imports back unchanged", () => {
    const csv = datasetToDfV1Csv(dataset, 4);
    const team = csv.split("\n")[1]!.split(",")[3]!;
    const hostile = csv.split(team).join(`=${team}`);
    const first = parseDfV1(hostile, { fearlessMode: "shared" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect([...first.dataset.roster.teamsById.values()].some((t) => t.name === `=${team}`)).toBe(true);

    const exported = datasetToDfV1Csv(first.dataset);
    for (const row of parseCsv(exported)) for (const cell of row.cells) expect(cell).not.toMatch(/^[=+\-@\t\r]/);
    expect(exported).toContain(`'=${team}`);

    const second = parseDfV1(exported, { fearlessMode: "shared" });
    expect(second.ok).toBe(true);
    if (second.ok) expect([...second.dataset.roster.teamsById.values()].some((t) => t.name === `=${team}`)).toBe(true);
  });
});
