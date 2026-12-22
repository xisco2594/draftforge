// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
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
    const names = new Set<string>();
    for (const r of base.rows) {
      names.add(r.blue_team);
      names.add(r.red_team);
    }
    const [teamA] = [...names];
    const evilDoc = JSON.stringify(base).split(JSON.stringify(teamA).slice(1, -1)).join(EVIL.replace(/\\/g, "\\\\").replace(/"/g, '\\"'));
    const res = parseDfV1(evilDoc, { fearlessMode: "shared" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const html = reportToHtml(buildReportModel(createInitialState(res.dataset), "2026-12-22 00:00 UTC"));
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(offenders(parsed.body)).toEqual([]);
    expect(html).not.toContain("<script>alert(1)");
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
