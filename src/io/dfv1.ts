/**
 * DraftForge v1 (DF v1) dataset format: one row per draft action. Own schema (not GRID's).
 * CSV header: series_id,game_no,patch,blue_team,red_team,winner_side,order,side,action,champion,role
 * JSON: { "schema": "draftforge/v1", "fearless_mode"?: "shared"|"per_team"|"off", "champions"?: [...], "rows": [...] } or a bare array of rows.
 * Validation is strict (zod + cross-row rules) and never throws: problems are returned as readable issues.
 */
import { z } from "zod";
import { csvEscape, csvUnneutralize, parseCsv } from "./csv.ts";
import {
  isArchetype,
  sortedPatches,
  type ActiveDataset,
} from "../app/dataset.ts";
import { maxGamesForFormat } from "../engine/fearless.ts";
import {
  ROLES,
  type Archetype,
  type Champion,
  type DraftAction,
  type FearlessMode,
  type GameDraftState,
  type HistoricalSeries,
  type Player,
  type PlayerComfort,
  type Role,
  type SeriesFormat,
  type Side,
  type Team,
} from "../engine/types.ts";

export const DF_V1_SCHEMA_ID = "draftforge/v1";
export const DF_V1_COLUMNS = [
  "series_id",
  "game_no",
  "patch",
  "blue_team",
  "red_team",
  "winner_side",
  "order",
  "side",
  "action",
  "champion",
  "role",
] as const;
export const MAX_DRAFT_ORDER = 20;
const MAX_REPORTED_ISSUES = 40;

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const text = (field: string) =>
  z.string({ error: (iss) => (iss.input === undefined ? `${field} is required` : `${field} must be text`) }).trim().min(1, `${field} must not be empty`);
const int = (field: string, min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && /^[+-]?\d+(?:\.0+)?$/.test(v.trim()) ? Number(v) : v), // integral decimal text only: no hex, exponent, "Infinity" or fractions
    z
      .number({ error: (iss) => (iss.input === undefined ? `${field} is required` : `${field} must be a whole number`) })
      .int(`${field} must be a whole number`)
      .min(min, `${field} must be between ${min} and ${max}`)
      .max(max, `${field} must be between ${min} and ${max}`)
  );

export const DfRowSchema = z.object({
  series_id: text("series_id"),
  game_no: int("game_no", 1, 5),
  patch: text("patch"),
  blue_team: text("blue_team"),
  red_team: text("red_team"),
  winner_side: z.preprocess(emptyToUndefined, z.enum(["blue", "red"], { error: "winner_side must be blue, red or empty" }).optional()),
  order: int("order", 1, MAX_DRAFT_ORDER),
  side: z.enum(["blue", "red"], { error: "side must be blue or red" }),
  action: z.enum(["ban", "pick"], { error: "action must be ban or pick" }),
  champion: text("champion"),
  role: z.preprocess(emptyToUndefined, z.enum(ROLES, { error: "role must be top, jungle, mid, bot, support or empty" }).optional()),
});
export type DfRow = z.infer<typeof DfRowSchema>;

const FearlessModeSchema = z.enum(["shared", "per_team", "off"], {
  error: "fearless_mode must be shared, per_team or off",
});

export const DfDocumentSchema = z.object({
  schema: z.literal(DF_V1_SCHEMA_ID, { error: `schema must be "${DF_V1_SCHEMA_ID}"` }).optional(),
  fearless_mode: FearlessModeSchema.optional(),
  champions: z
    .array(
      z.object({
        name: text("champions[].name"),
        role: z.enum(ROLES).optional(),
        archetypes: z.array(z.string()).optional(),
      })
    )
    .optional(),
  rows: z.array(z.unknown(), { error: (iss) => (iss.input === undefined ? "rows is required" : "rows must be an array") }),
});

export interface ImportIssue {
  /** "line 12" (CSV), "row 12" (JSON) or "file". */
  readonly where: string;
  readonly message: string;
}

export interface ImportStats {
  readonly rows: number;
  readonly series: number;
  readonly games: number;
  readonly teams: number;
  readonly champions: number;
}

export type ImportResult =
  | { readonly ok: true; readonly dataset: ActiveDataset; readonly stats: ImportStats; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly issues: readonly ImportIssue[]; readonly hiddenIssueCount: number };

export interface ImportOptions {
  /** Used for CSV (which has no header block) and as the JSON default. Defaults to "shared". */
  readonly fearlessMode?: FearlessMode;
  readonly label?: string;
}

interface LocatedRow {
  readonly where: string;
  readonly row: DfRow;
}

function fail(issues: ImportIssue[]): ImportResult {
  return {
    ok: false,
    issues: issues.slice(0, MAX_REPORTED_ISSUES),
    hiddenIssueCount: Math.max(0, issues.length - MAX_REPORTED_ISSUES),
  };
}

function formatZodIssues(prefix: string, err: z.ZodError): ImportIssue[] {
  return err.issues.map((i) => ({
    where: prefix,
    message: i.path.length > 0 && !i.message.includes(String(i.path[0])) ? `${i.path.join(".")}: ${i.message}` : i.message,
  }));
}

function slug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s.length > 0 ? s : "x";
}

/** Parses DF v1 text (JSON or CSV) into a validated, ready-to-use dataset. Never throws. */
export function parseDfV1(input: string, options: ImportOptions = {}): ImportResult {
  const trimmed = input.trim();
  if (trimmed === "") {
    return fail([{ where: "file", message: "The input is empty. Paste DF v1 JSON/CSV or choose a file." }]);
  }
  const located: LocatedRow[] = [];
  const issues: ImportIssue[] = [];
  let fearlessMode: FearlessMode = options.fearlessMode ?? "shared";
  let champDefs: { name: string; role?: Role; archetypes?: string[] }[] = [];

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch (e) {
      return fail([{ where: "file", message: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` }]);
    }
    const doc = Array.isArray(json) ? { rows: json } : json;
    const parsedDoc = DfDocumentSchema.safeParse(doc);
    if (!parsedDoc.success) return fail(formatZodIssues("file", parsedDoc.error));
    if (parsedDoc.data.fearless_mode) fearlessMode = parsedDoc.data.fearless_mode;
    champDefs = parsedDoc.data.champions ?? [];
    parsedDoc.data.rows.forEach((raw, idx) => {
      const where = `row ${idx + 1}`;
      const res = DfRowSchema.safeParse(raw);
      if (res.success) located.push({ where, row: res.data });
      else issues.push(...formatZodIssues(where, res.error));
    });
  } else {
    const csv = parseCsv(input);
    const header = csv[0];
    if (!header) return fail([{ where: "file", message: "The CSV has no header line." }]);
    const cols = header.cells.map((c) => c.trim().toLowerCase());
    const missing = DF_V1_COLUMNS.filter((c) => c !== "role" && c !== "winner_side" && !cols.includes(c));
    if (missing.length > 0) {
      return fail([
        {
          where: "line 1",
          message: `Missing required column(s): ${missing.join(", ")}. Expected header: ${DF_V1_COLUMNS.join(",")}`,
        },
      ]);
    }
    for (const r of csv.slice(1)) {
      const where = `line ${r.line}`;
      if (r.cells.length > cols.length) {
        issues.push({ where, message: `Too many fields (${r.cells.length}, header has ${cols.length}).` });
        continue;
      }
      const obj: Record<string, string> = {};
      cols.forEach((c, i) => {
        obj[c] = csvUnneutralize((r.cells[i] ?? "").trim());
      });
      const res = DfRowSchema.safeParse(obj);
      if (res.success) located.push({ where, row: res.data });
      else issues.push(...formatZodIssues(where, res.error));
    }
  }

  if (located.length === 0 && issues.length === 0) {
    return fail([{ where: "file", message: "No draft rows found." }]);
  }
  issues.push(...crossValidate(located, fearlessMode));
  if (issues.length > 0) return fail(issues);

  const built = buildDataset(located.map((l) => l.row), fearlessMode, champDefs, options.label);
  if (!built.ok) return fail(built.issues);
  return built;
}

/** Cross-row rules: consistency per game, duplicates, repeated champions, continuity and Fearless locks. */
function crossValidate(rows: readonly LocatedRow[], mode: FearlessMode): ImportIssue[] {
  const issues: ImportIssue[] = [];
  const seenOrder = new Map<string, string>();
  const gameMeta = new Map<string, { patch: string; blue: string; red: string; winner: Side | undefined; where: string }>();
  const gameChamps = new Map<string, Map<string, string>>();
  const gamesBySeries = new Map<string, Set<number>>();
  const picksByGame = new Map<string, { champion: string; team: string }[]>();
  const actionsByGame = new Map<string, { champion: string; team: string; action: string; where: string }[]>();

  for (const { row, where } of rows) {
    const gameKey = `${row.series_id}#${row.game_no}`;
    if (row.blue_team === row.red_team) {
      issues.push({ where, message: `blue_team and red_team are the same ("${row.blue_team}").` });
    }
    const orderKey = `${gameKey}#${row.order}`;
    const prev = seenOrder.get(orderKey);
    if (prev) issues.push({ where, message: `Duplicate row: series "${row.series_id}" game ${row.game_no} order ${row.order} already appears at ${prev}.` });
    else seenOrder.set(orderKey, where);

    const meta = gameMeta.get(gameKey);
    if (!meta) {
      gameMeta.set(gameKey, { patch: row.patch, blue: row.blue_team, red: row.red_team, winner: row.winner_side, where });
    } else {
      if (meta.patch !== row.patch || meta.blue !== row.blue_team || meta.red !== row.red_team || meta.winner !== row.winner_side) {
        issues.push({
          where,
          message: `Inconsistent game header: patch, blue_team, red_team and winner_side must be identical on every row of series "${row.series_id}" game ${row.game_no} (first seen at ${meta.where}).`,
        });
      }
    }

    const champs = gameChamps.get(gameKey) ?? new Map<string, string>();
    gameChamps.set(gameKey, champs);
    const firstUse = champs.get(row.champion);
    if (firstUse) {
      issues.push({ where, message: `Champion "${row.champion}" is repeated in series "${row.series_id}" game ${row.game_no} (first used at ${firstUse}).` });
    } else champs.set(row.champion, where);

    const set = gamesBySeries.get(row.series_id) ?? new Set<number>();
    set.add(row.game_no);
    gamesBySeries.set(row.series_id, set);

    const team = row.side === "blue" ? row.blue_team : row.red_team;
    const list = actionsByGame.get(gameKey) ?? [];
    list.push({ champion: row.champion, team, action: row.action, where });
    actionsByGame.set(gameKey, list);
    if (row.action === "pick") {
      const picks = picksByGame.get(gameKey) ?? [];
      picks.push({ champion: row.champion, team });
      picksByGame.set(gameKey, picks);
    }
  }

  for (const [seriesId, games] of gamesBySeries) {
    const max = Math.max(...games);
    for (let g = 1; g <= max; g++) {
      if (!games.has(g)) issues.push({ where: "file", message: `Series "${seriesId}" has game ${max} but no rows for game ${g}.` });
    }
  }

  // Fearless: compare each game against the picks of earlier games of the same series (same rules as the engine).
  if (mode !== "off") {
    for (const [gameKey, acts] of actionsByGame) {
      const [seriesId, gameNoText] = gameKey.split("#") as [string, string];
      const gameNo = Number(gameNoText);
      for (const a of acts) {
        for (let g = 1; g < gameNo; g++) {
          const earlier = picksByGame.get(`${seriesId}#${g}`) ?? [];
          const hit = earlier.find((p) => p.champion === a.champion && (mode === "shared" || p.team === a.team));
          const relevant = mode === "shared" || a.action === "pick";
          if (hit && relevant) {
            issues.push({
              where: a.where,
              message: `Fearless violation (${mode}): "${a.champion}" was picked in game ${g} of series "${seriesId}" and cannot be ${a.action === "pick" ? "picked" : "banned"} in game ${gameNo}.`,
            });
            break;
          }
        }
      }
    }
  }
  return issues;
}

function inferFormat(maxGame: number): SeriesFormat {
  if (maxGame <= maxGamesForFormat("bo1")) return "bo1";
  if (maxGame <= maxGamesForFormat("bo3")) return "bo3";
  return "bo5";
}

type BuildResult = Extract<ImportResult, { ok: true }> | { readonly ok: false; readonly issues: ImportIssue[] };

function buildDataset(
  rows: readonly DfRow[],
  fearlessMode: FearlessMode,
  champDefs: readonly { name: string; role?: Role | undefined; archetypes?: string[] | undefined }[],
  label?: string
): BuildResult {
  const issues: ImportIssue[] = [];

  // Champions
  const roleVotes = new Map<string, Map<Role, number>>();
  for (const r of rows) {
    if (r.action === "pick" && r.role) {
      const m = roleVotes.get(r.champion) ?? new Map<Role, number>();
      m.set(r.role, (m.get(r.role) ?? 0) + 1);
      roleVotes.set(r.champion, m);
    }
  }
  const defsByName = new Map(champDefs.map((c) => [c.name, c] as const));
  const names = [...new Set(rows.map((r) => r.champion))].sort((a, b) => a.localeCompare(b));
  const champions: Champion[] = [];
  const idByName = new Map<string, string>();
  const usedIds = new Set<string>();
  for (const name of names) {
    let id = `c-${slug(name)}`;
    for (let n = 2; usedIds.has(id); n++) id = `c-${slug(name)}-${n}`;
    usedIds.add(id);
    idByName.set(name, id);
    const def = defsByName.get(name);
    const votes = roleVotes.get(name);
    let voted: Role = "mid";
    if (votes) {
      let best = -1;
      for (const [role, count] of votes) {
        if (count > best || (count === best && role < voted)) {
          best = count;
          voted = role;
        }
      }
    }
    const archetypes: Archetype[] = [];
    for (const a of def?.archetypes ?? []) {
      if (isArchetype(a)) archetypes.push(a as Archetype);
      else issues.push({ where: "file", message: `champions: "${name}" has unknown archetype "${a}".` });
    }
    champions.push({
      id,
      name,
      primaryRole: def?.role ?? voted,
      flexRoles: [],
      archetypes,
      metaTier: {},
    });
  }
  if (issues.length > 0) return { ok: false, issues };
  const championsById = new Map(champions.map((c) => [c.id, c] as const));

  // Teams
  const teamNames = [...new Set(rows.flatMap((r) => [r.blue_team, r.red_team]))].sort((a, b) => a.localeCompare(b));
  const teamIdByName = new Map<string, string>();
  const usedTeamIds = new Set<string>();
  for (const name of teamNames) {
    let id = `t-${slug(name)}`;
    for (let n = 2; usedTeamIds.has(id); n++) id = `t-${slug(name)}-${n}`;
    usedTeamIds.add(id);
    teamIdByName.set(name, id);
  }

  // Pools derived from pick frequency per team and role.
  const poolCounts = new Map<string, Map<Role, Map<string, number>>>();
  for (const r of rows) {
    if (r.action !== "pick" || !r.role) continue;
    const team = r.side === "blue" ? r.blue_team : r.red_team;
    const byRole = poolCounts.get(team) ?? new Map<Role, Map<string, number>>();
    const byChamp = byRole.get(r.role) ?? new Map<string, number>();
    byChamp.set(r.champion, (byChamp.get(r.champion) ?? 0) + 1);
    byRole.set(r.role, byChamp);
    poolCounts.set(team, byRole);
  }
  const teams: Team[] = teamNames.map((name) => {
    const id = teamIdByName.get(name)!;
    const tag = name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase().padEnd(3, "X");
    const players = {} as Record<Role, Player>;
    for (const role of ROLES) {
      const counts = poolCounts.get(name)?.get(role);
      const max = counts ? Math.max(...counts.values()) : 0;
      const pool: PlayerComfort[] = counts
        ? [...counts.entries()]
            .map(([champ, count]) => ({
              championId: idByName.get(champ)!,
              comfort: Math.round((0.5 + 0.5 * (count / max)) * 100) / 100,
            }))
            .sort((a, b) => b.comfort - a.comfort || a.championId.localeCompare(b.championId))
        : [];
      players[role] = { id: `${id}-${role}`, handle: `${tag}-${role.toUpperCase()}`, role, pool };
    }
    return { id, name, tag, players };
  });
  const teamsById = new Map(teams.map((t) => [t.id, t] as const));

  // Series
  const bySeries = new Map<string, DfRow[]>();
  for (const r of rows) {
    const list = bySeries.get(r.series_id) ?? [];
    list.push(r);
    bySeries.set(r.series_id, list);
  }
  const series: HistoricalSeries[] = [];
  for (const [seriesId, seriesRows] of [...bySeries.entries()].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }))) {
    const byGame = new Map<number, DfRow[]>();
    for (const r of seriesRows) {
      const list = byGame.get(r.game_no) ?? [];
      list.push(r);
      byGame.set(r.game_no, list);
    }
    const gameNumbers = [...byGame.keys()].sort((a, b) => a - b);
    const games: GameDraftState[] = gameNumbers.map((gameNumber) => {
      const gameRows = [...byGame.get(gameNumber)!].sort((a, b) => a.order - b.order);
      const first = gameRows[0]!;
      const actions: DraftAction[] = gameRows.map((r) => ({
        order: r.order,
        side: r.side,
        action: r.action,
        championId: idByName.get(r.champion)!,
        ...(r.role ? { role: r.role } : {}),
      }));
      return {
        gameNumber,
        blueTeamId: teamIdByName.get(first.blue_team)!,
        redTeamId: teamIdByName.get(first.red_team)!,
        actions,
        ...(first.winner_side ? { winnerSide: first.winner_side } : {}),
      };
    });
    series.push({
      seriesId,
      patch: seriesRows[0]!.patch,
      format: inferFormat(Math.max(...gameNumbers)),
      fearlessMode,
      games,
    });
  }

  const warnings: string[] = [];
  if (!rows.some((r) => r.action === "pick" && r.role)) {
    warnings.push("No pick rows carry a role: pool pressure and comfort have no data. Add the role column to picks to enable them.");
  }
  warnings.push("Player pools are derived from pick frequency per team and role (comfort 0.50-1.00). Champion archetypes are empty unless supplied in 'champions'.");
  if (!champDefs.some((c) => (c.archetypes?.length ?? 0) > 0)) {
    warnings.push("No archetype tags supplied: archetype tendencies and archetype synergy will be empty.");
  }

  const dataset: ActiveDataset = {
    kind: "imported",
    label: label ?? `Imported DF v1 dataset (${series.length} series, ${teams.length} teams, ${champions.length} champions)`,
    roster: { champions, championsById, teams, teamsById },
    series,
    patches: sortedPatches(series),
    fearlessMode,
    notes: warnings,
  };
  return {
    ok: true,
    dataset,
    warnings,
    stats: {
      rows: rows.length,
      series: series.length,
      games: series.reduce((n, s) => n + s.games.length, 0),
      teams: teams.length,
      champions: champions.length,
    },
  };
}

/** Exports history as DF v1 rows (names instead of ids). */
export function datasetToRows(dataset: ActiveDataset, maxSeries?: number): DfRow[] {
  const rows: DfRow[] = [];
  const list = maxSeries === undefined ? dataset.series : dataset.series.slice(0, maxSeries);
  for (const s of list) {
    for (const g of s.games) {
      const blue = dataset.roster.teamsById.get(g.blueTeamId)?.name ?? g.blueTeamId;
      const red = dataset.roster.teamsById.get(g.redTeamId)?.name ?? g.redTeamId;
      for (const a of g.actions) {
        rows.push({
          series_id: s.seriesId,
          game_no: g.gameNumber,
          patch: s.patch,
          blue_team: blue,
          red_team: red,
          ...(g.winnerSide ? { winner_side: g.winnerSide } : {}),
          order: a.order,
          side: a.side,
          action: a.action,
          champion: dataset.roster.championsById.get(a.championId)?.name ?? a.championId,
          ...(a.role ? { role: a.role } : {}),
        });
      }
    }
  }
  return rows;
}

export function datasetToDfV1Json(dataset: ActiveDataset, maxSeries?: number): string {
  const champions = dataset.roster.champions.map((c) => ({ name: c.name, role: c.primaryRole, archetypes: [...c.archetypes] }));
  return JSON.stringify(
    { schema: DF_V1_SCHEMA_ID, fearless_mode: dataset.fearlessMode, champions, rows: datasetToRows(dataset, maxSeries) },
    null,
    1
  );
}

export function datasetToDfV1Csv(dataset: ActiveDataset, maxSeries?: number): string {
  const lines = [DF_V1_COLUMNS.join(",")];
  for (const r of datasetToRows(dataset, maxSeries)) {
    lines.push(
      DF_V1_COLUMNS.map((c) => csvEscape(String((r as Record<string, unknown>)[c] ?? ""))).join(",")
    );
  }
  return `${lines.join("\n")}\n`;
}

