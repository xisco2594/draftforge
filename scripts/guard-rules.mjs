/**
 * Shared rules for scripts/ip-scan.mjs and scripts/data-guard.mjs.
 * This file lists the terms the guards look for, so it (and the two tests that must quote them: tests/guards.test.ts and
 * tests/synth.test.ts) is skipped by the real-world-name check of ip-scan, and by nothing else.
 * Matching is by file name, by exact field names and by a deny-list of real-world names; it is a tripwire for
 * accidents, not a proof that content is original. Review media by hand; the media manifest pins what was reviewed.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** File names that must never be tracked or sit in the working tree outside the ignored local-data folders: *grid*.json, *grid*.jsonl, *grid*.csv (+ ndjson/tsv and compressed variants). */
export const GRID_FILENAME = /grid[^/\\]*\.(?:json|jsonl|ndjson|csv|tsv)(?:\.(?:gz|zip|zst|bz2|xz))?$/i;
export const GRID_FOLDERS = ["data/grid/", "grid-data/", ".local-data/", "stl-hackathon-2026-grid-starter/"];
export const DATA_EXT = new Set([".json", ".jsonl", ".ndjson", ".csv", ".tsv"]);
/** Data files that are project configuration, not datasets. */
export const DATA_FILE_ALLOWLIST = new Set(["package.json", "package-lock.json", "tsconfig.json"]);
export const MAX_DATA_FILE_BYTES = 1_048_576;
export const MAX_TEXT_SCAN_BYTES = 2_000_000;

/** Field names that identify real people/accounts or GRID records. Matched as whole identifiers, case-insensitive. */
export const FORBIDDEN_FIELDS = [
  "puuid",
  "summonerName",
  "summoner_name",
  "riotId",
  "riot_id",
  "accountId",
  "account_id",
  "steamId",
  "steam_id",
  "realName",
  "real_name",
  "gridSeriesId",
  "grid_series_id",
  "gridPlayerId",
  "grid_player_id",
  "gridTeamId",
  "grid_team_id",
];
export const GRID_MARKERS = [/\b(?:api|central-data|file-download)\.grid\.gg\b/i, /\bGRID_API_KEY\b/];

export const RIOT_CHAMPION_NAMES = [
  "Ahri", "Akali", "Yasuo", "Yone", "Jinx", "Vayne", "Thresh", "Teemo", "Ezreal", "Lee Sin", "Kai'Sa", "Katarina", "LeBlanc",
  "Lucian", "Morgana", "Nautilus", "Pyke", "Riven", "Sylas", "Viego", "Jhin", "Caitlyn", "Camille", "Fiora", "Irelia", "Kayn",
  "Kha'Zix", "Lissandra", "Malphite", "Nidalee", "Orianna", "Rakan", "Renekton", "Senna", "Syndra", "Tristana", "Twisted Fate",
  "Miss Fortune", "Mordekaiser", "Blitzcrank", "Gangplank", "Hecarim", "Heimerdinger", "Illaoi", "Kassadin", "Tryndamere",
  "Volibear", "Wukong", "Xayah", "Xerath", "Ziggs", "Zilean", "Zyra", "Darius", "Garen", "Nasus", "Vladimir", "Warwick", "Yorick",
  "Aurelion Sol", "Dr. Mundo", "Cho'Gath", "Vel'Koz", "Rek'Sai", "Bel'Veth", "K'Sante", "Master Yi",
];
export const PRO_PLAYER_HANDLES = [
  "Faker", "Chovy", "Keria", "Gumayusi", "ShowMaker", "Rekkles", "Bjergsen", "Perkz", "Jankos", "Elyoya", "Caedrel", "Doublelift",
  "Meteos", "Tarzan", "Bengi", "Zven", "Mikyx", "Hans Sama", "Razork", "Oner",
];
export const PRO_TEAM_NAMES = [
  "T1 Esports", "Gen.G", "G2 Esports", "Fnatic", "Team Liquid", "FlyQuest", "Dplus KIA", "KT Rolster", "Hanwha Life",
  "Bilibili Gaming", "JD Gaming", "Top Esports", "Karmine Corp", "Team Vitality", "Movistar KOI", "100 Thieves", "Evil Geniuses",
  "Team SoloMid", "NRG Esports", "Natus Vincere", "Misfits Gaming", "Excel Esports", "MAD Lions", "SK Gaming",
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (names) => new RegExp("(?<![A-Za-z0-9])(?:" + names.map(escapeRe).join("|") + ")(?![A-Za-z0-9])", "g");
const RESTRICTED = [
  ["Riot champion name", wordRe(RIOT_CHAMPION_NAMES)],
  ["professional player handle", wordRe(PRO_PLAYER_HANDLES)],
  ["professional team name", wordRe(PRO_TEAM_NAMES)],
];
const FIELD_RE = new RegExp("(?<![A-Za-z0-9_])(?:" + FORBIDDEN_FIELDS.map(escapeRe).join("|") + ")(?![A-Za-z0-9_])", "i");

/** Restricted real-world names found in a text (deduplicated "kind: name"). */
export function restrictedNames(text) {
  const found = new Set();
  for (const [kind, re] of RESTRICTED) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) found.add(`${kind} "${m[0]}"`);
  }
  return [...found];
}

/** Forbidden field names / GRID markers found in a text. */
export function forbiddenContent(text) {
  const out = [];
  const f = FIELD_RE.exec(text);
  if (f) out.push(`forbidden field "${f[0]}"`);
  for (const re of GRID_MARKERS) {
    const m = re.exec(text);
    if (m) out.push(`GRID marker "${m[0]}"`);
  }
  return out;
}

export function extOf(name) {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
}

export const toPosix = (p) => p.split(sep).join("/");
export const sha256File = (abs) => createHash("sha256").update(readFileSync(abs)).digest("hex");

export const MEDIA_MANIFEST = "docs/media-manifest.json";
export const MEDIA_DIRS = ["docs/screens/", "docs/screenshots/", "docs/demo/"];

function* walkFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(p);
    else if (entry.isFile()) yield p;
  }
}

/** Every file under docs/screens, docs/screenshots and docs/demo must be pinned (sha256 + size) in docs/media-manifest.json, and nothing in the manifest may be missing. */
export function mediaManifestViolations(root) {
  const violations = [];
  const manifestPath = join(root, MEDIA_MANIFEST);
  const files = new Map();
  for (const dir of MEDIA_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    for (const f of walkFiles(abs)) files.set(toPosix(relative(root, f)), f);
  }
  if (files.size === 0 && !existsSync(manifestPath)) return violations;
  if (!existsSync(manifestPath)) {
    return [`${MEDIA_MANIFEST}: missing, but ${files.size} media file(s) exist (run: node scripts/media-manifest.mjs --write after reviewing them)`];
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    return [`${MEDIA_MANIFEST}: invalid JSON (${e instanceof Error ? e.message : String(e)})`];
  }
  const entries = manifest && typeof manifest === "object" && manifest.files && typeof manifest.files === "object" ? manifest.files : {};
  for (const [rel, abs] of files) {
    const e = entries[rel];
    if (!e) {
      violations.push(`${rel}: media file not pinned in ${MEDIA_MANIFEST} (review it, then run node scripts/media-manifest.mjs --write)`);
      continue;
    }
    if (statSync(abs).size !== e.bytes || sha256File(abs) !== e.sha256) violations.push(`${rel}: content changed since it was reviewed (sha256/size differ from ${MEDIA_MANIFEST})`);
  }
  for (const rel of Object.keys(entries)) if (!files.has(rel)) violations.push(`${rel}: listed in ${MEDIA_MANIFEST} but the file is missing`);
  return violations;
}

export function listMediaFiles(root) {
  const out = [];
  for (const dir of MEDIA_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    for (const f of walkFiles(abs)) out.push(toPosix(relative(root, f)));
  }
  return out.sort();
}
