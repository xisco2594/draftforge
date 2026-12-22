/**
 * Match-Prep Report: one structured model rendered to Markdown, printable HTML and JSON.
 * Every claim carries its n and the evidence series ids it comes from.
 */
import { RIOT_LEGAL_NOTICE, SYNTHETIC_MODEL_LABEL } from "../legal.ts";
import { championName, teamName } from "../app/dataset.ts";
import { currentTeams, edgeResult, poolReports, rivalTendencies, whatIfResult } from "../app/selectors.ts";
import type { AppState } from "../app/state.ts";
import { formatEdgeIndex } from "../engine/draftEdge.ts";
import { getSeriesScore } from "../engine/fearless.ts";
import { ROLES, type WilsonEstimate } from "../engine/types.ts";

export interface ReportTable {
  readonly head: readonly string[];
  readonly rows: readonly (readonly string[])[];
}
export interface ReportSection {
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly bullets?: readonly string[];
  readonly table?: ReportTable;
}
export interface ReportModel {
  readonly schema: "draftforge-report/v1";
  readonly title: string;
  readonly generatedOn: string;
  readonly meta: readonly (readonly [string, string])[];
  readonly sections: readonly ReportSection[];
  readonly legal: string;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
export const formatWilson = (e: WilsonEstimate) =>
  `${pct(e.proportion)} (n=${e.total}, 95% Wilson [${pct(e.lower)}, ${pct(e.upper)}])${e.insufficientSample ? " - insufficient sample" : ""}`;
const idsText = (ids: readonly string[], max = 6) =>
  ids.length === 0 ? "-" : ids.slice(0, max).join(", ") + (ids.length > max ? ` (+${ids.length - max} more)` : "");

export function buildReportModel(state: AppState, generatedOn: string): ReportModel {
  const ds = state.dataset;
  const { game, blueTeam, redTeam } = currentTeams(state);
  const ours = teamName(ds, state.ourTeamId);
  const rival = teamName(ds, state.rivalTeamId);
  const score = getSeriesScore(state.series);
  const cfg = state.series.config;
  const sections: ReportSection[] = [];

  // 1. Series
  sections.push({
    heading: "1. Series state",
    paragraphs: [
      `${cfg.format.toUpperCase()} - Fearless mode: ${cfg.fearlessMode} - patch ${state.series.patch} - currently Game ${game.gameNumber}. Score: ${[...Object.entries(score.scores)].map(([id, w]) => `${teamName(ds, id)} ${w}`).join(" - ") || "0 - 0"}${score.finished ? " (series finished)" : ""}.`,
    ],
    table: {
      head: ["Game", "Blue", "Red", "Winner", "Bans (order)", "Picks (order)"],
      rows: state.series.games.map((g) => [
        `G${g.gameNumber}`,
        teamName(ds, g.blueTeamId),
        teamName(ds, g.redTeamId),
        g.winnerSide ? (g.winnerSide === "blue" ? "Blue" : "Red") : "-",
        g.actions.filter((a) => a.action === "ban").map((a) => `${a.side.charAt(0).toUpperCase()}:${championName(ds, a.championId)}`).join(", ") || "-",
        g.actions.filter((a) => a.action === "pick").map((a) => `${a.side.charAt(0).toUpperCase()}:${championName(ds, a.championId)}`).join(", ") || "-",
      ]),
    },
  });

  // 2. Pool pressure
  const pools = poolReports(state);
  const poolRows: string[][] = [];
  for (const [label, rep] of [
    ["Blue", pools.blue],
    ["Red", pools.red],
  ] as const) {
    for (const role of ROLES) {
      const r = rep.byRole[role];
      poolRows.push([
        `${label} - ${rep.teamName}`,
        role,
        r.playerHandle,
        `${r.remainingCount}/${r.totalViable}`,
        r.severity === "healthy" ? "ok" : r.remainingCount <= 3 ? `ALERT (<= 3 viable)${r.severity === "critical" ? " - critical" : ""}` : r.severity,
        r.remainingViable.slice(0, 5).map((p) => `${championName(ds, p.championId)} ${Math.round(p.comfort * 100)}%`).join(", ") || "-",
      ]);
    }
  }
  sections.push({
    heading: "2. Pool pressure (viable = comfort >= 65%)",
    paragraphs: [`Source: player comfort pools of the active dataset after Fearless locks of Game ${game.gameNumber}.`],
    table: { head: ["Team", "Role", "Player", "Viable left", "Status", "Top remaining (comfort)"], rows: poolRows },
    bullets: [...pools.blue.collapseAlerts, ...pools.red.collapseAlerts],
  });

  // 3. Tendencies
  const t = rivalTendencies(state);
  const f = state.filters;
  sections.push({
    heading: `3. Rival tendencies: ${rival}`,
    paragraphs: [
      `Filters: patch ${f.patch}, side ${f.side}, phase ${f.phase}. Evidence: ${t.gamesPlayed} games in ${t.seriesPlayed} series (G1: ${t.game1Count}, G3+: ${t.lateGamesCount}). Every rate is shown with n and a 95% Wilson interval.`,
    ],
    table: {
      head: ["Tendency", "Rate (n, 95% Wilson)", "Evidence series"],
      rows: [
        ...t.championPicks.slice(0, 8).map((x) => [`Picks ${championName(ds, x.key)}`, formatWilson(x.estimate), idsText(x.evidenceSeriesIds)]),
        ...t.firstRoundBansMade.slice(0, 5).map((x) => [`First-round ban ${championName(ds, x.key)}`, formatWilson(x.estimate), idsText(x.evidenceSeriesIds)]),
        ...t.archetypePicks.slice(0, 5).map((x) => [`Archetype ${x.key}`, formatWilson(x.estimate), idsText(x.evidenceSeriesIds)]),
      ],
    },
  });
  sections.push({
    heading: "4. Game 1 vs Game 3+ shifts (Fearless pressure)",
    table: {
      head: ["Key", "G1", "G3+", "Delta (pp)", "Sample"],
      rows: [
        ...t.archetypeShiftG1VsLate.slice(0, 4).map((x) => [`Archetype ${x.key}`, formatWilson(x.game1), formatWilson(x.lateGames), (x.delta * 100).toFixed(1), x.insufficientSample ? "insufficient sample" : "ok"]),
        ...t.championShiftG1VsLate.slice(0, 4).map((x) => [`Champion ${championName(ds, x.key)}`, formatWilson(x.game1), formatWilson(x.lateGames), (x.delta * 100).toFixed(1), x.insufficientSample ? "insufficient sample" : "ok"]),
      ],
    },
  });

  // 5. What-if
  const w = whatIfResult(state);
  if (w) {
    const bullets = [...w.counterSuggestions];
    sections.push({
      heading: `5. What if we ban ${championName(ds, w.championIdBanned)} in G1?`,
      paragraphs: [
        `Sample n=${w.sampleSize} (minimum ${w.minSample}). Verdict: ${w.verdict}. ${w.recommendation === null ? "No historical recommendation is made." : "Recommendation is based on the historical evidence below."}`,
        w.disclaimer,
      ],
      bullets,
      table:
        w.recommendation === null
          ? undefined
          : {
              head: ["Pivot pick in G1-G2", "Rate (n, 95% Wilson)", "Evidence series"],
              rows: w.historical.g1G2PivotPicks.map((p) => [championName(ds, p.championId), formatWilson(p.estimate), idsText(p.evidenceSeriesIds)]),
            },
    });
  } else {
    sections.push({ heading: "5. What-if ban", paragraphs: ["No what-if champion selected."] });
  }

  // 6. Draft edge
  const edge = edgeResult(state);
  sections.push({
    heading: `6. Draft Edge (${SYNTHETIC_MODEL_LABEL})`,
    paragraphs: [
      `Heuristic edge index (0-100, not a win probability): Blue (${blueTeam.name}) ${formatEdgeIndex(edge.blueEdgeIndex)} / Red (${redTeam.name}) ${formatEdgeIndex(edge.redEdgeIndex)}. ${edge.disclaimer} It never claims to predict real matches.`,
    ],
    table: {
      head: ["Factor", "Raw delta (blue - red)", "Weight", "Contribution to blue logit"],
      rows: edge.factors.map((x) => [x.name, x.rawDelta.toFixed(3), x.weight.toFixed(2), (x.contribution >= 0 ? "+" : "") + x.contribution.toFixed(3)]),
    },
  });

  sections.push({
    heading: "Sources and caveats",
    bullets: [
      `Dataset: ${ds.label}.`,
      ...ds.notes,
      "Rates are associations in historical or synthetic drafts, not causation.",
      "Imported data stays in the browser; nothing is uploaded.",
    ],
  });

  return {
    schema: "draftforge-report/v1",
    title: `Match-Prep Report: ${ours} vs ${rival}`,
    generatedOn,
    meta: [
      ["Generated", generatedOn],
      ["Our team", ours],
      ["Rival", rival],
      ["Series", `${state.series.seriesId} (${cfg.format.toUpperCase()}, Fearless ${cfg.fearlessMode})`],
      ["Dataset", ds.kind === "synthetic" ? "synthetic (fictional)" : "imported DF v1"],
    ],
    sections,
    legal: RIOT_LEGAL_NOTICE,
  };
}

const mdCell = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function reportToMarkdown(m: ReportModel): string {
  const out: string[] = [`# ${m.title}`, ""];
  for (const [k, v] of m.meta) out.push(`- **${k}:** ${v}`);
  out.push("");
  for (const s of m.sections) {
    out.push(`## ${s.heading}`, "");
    for (const p of s.paragraphs ?? []) out.push(p, "");
    if (s.table) {
      out.push(`| ${s.table.head.map(mdCell).join(" | ")} |`, `| ${s.table.head.map(() => "---").join(" | ")} |`);
      for (const r of s.table.rows) out.push(`| ${r.map(mdCell).join(" | ")} |`);
      out.push("");
    }
    for (const b of s.bullets ?? []) out.push(`- ${b}`);
    if ((s.bullets ?? []).length > 0) out.push("");
  }
  out.push("---", "", `*${m.legal}*`, "");
  return out.join("\n");
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const REPORT_CSS = `
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#10151c;background:#fff;max-width:960px;margin:24px auto;padding:0 16px}
h1{font-size:24px;border-bottom:3px solid #f5a524;padding-bottom:6px} h2{font-size:17px;margin-top:26px;color:#0b1424}
table{border-collapse:collapse;width:100%;margin:8px 0;font-size:12.5px} th,td{border:1px solid #c5ccd6;padding:4px 7px;text-align:left;vertical-align:top}
th{background:#0b1424;color:#fff} tr:nth-child(even) td{background:#f3f6fa} .meta{color:#3b4656}
.legal{margin-top:30px;border-top:1px solid #c5ccd6;padding-top:10px;font-size:11.5px;color:#3b4656}
@media print{body{margin:0;max-width:none} h2{break-after:avoid} table{break-inside:avoid}}`;

export function reportToHtml(m: ReportModel): string {
  const e = escapeHtml;
  const body: string[] = [`<h1>${e(m.title)}</h1>`, `<ul class="meta">${m.meta.map(([k, v]) => `<li><strong>${e(k)}:</strong> ${e(v)}</li>`).join("")}</ul>`];
  for (const s of m.sections) {
    body.push(`<h2>${e(s.heading)}</h2>`);
    for (const p of s.paragraphs ?? []) body.push(`<p>${e(p)}</p>`);
    if (s.table) {
      body.push(
        `<table><thead><tr>${s.table.head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows
          .map((r) => `<tr>${r.map((c) => `<td>${e(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      );
    }
    if ((s.bullets ?? []).length > 0) body.push(`<ul>${(s.bullets ?? []).map((b) => `<li>${e(b)}</li>`).join("")}</ul>`);
  }
  body.push(`<p class="legal">${e(m.legal)}</p>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(m.title)}</title><style>${REPORT_CSS}</style></head><body>${body.join("")}</body></html>`;
}

export function reportToJson(m: ReportModel): string {
  return JSON.stringify(m, null, 2);
}
