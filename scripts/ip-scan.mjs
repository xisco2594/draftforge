#!/usr/bin/env node
/**
 * DraftForge IP scan (spec section 4, anti-copyright).
 * Fails (exit 1) when the project contains:
 *  - raster images (.png .jpg .jpeg .webp .gif .ico) outside docs/screens/ and docs/screenshots/, or video/audio outside docs/demo/
 *  - static .svg files (champion glyphs must be generated in code by src/synth/glyph.ts)
 *  - inline SVG markup (only src/synth/glyph.ts may contain it), data:image URIs or image url() references in any scanned text file
 *  - real Riot champion names, professional player handles or team names in any scanned text file (deny-list in scripts/guard-rules.mjs;
 *    only the three files in NAME_CHECK_EXEMPT are skipped for this one check, because they must quote the names)
 *  - *grid*.json / *grid*.jsonl / *grid*.csv files anywhere outside the git-ignored local data folders
 *  - text files too large to scan (> 2 MB) outside dist/ (dist/ is build output: its text is not scanned, its file types still are)
 * Scanned text extensions: see TEXT_EXT. Binary files other than the media types above are not inspected. The scripts and tests of the
 * guards themselves are scanned like any other file.
 *  - media (docs/screens, docs/screenshots, docs/demo) that is not pinned by hash in docs/media-manifest.json, or whose hash changed
 * Usage: node scripts/ip-scan.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { GRID_FILENAME, GRID_FOLDERS, MAX_TEXT_SCAN_BYTES, extOf, mediaManifestViolations, restrictedNames } from "./guard-rules.mjs";

const RASTER = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico"]);
const MOTION = new Set([".mp4", ".webm", ".mov", ".avi", ".mkv", ".m4v", ".mp3", ".wav", ".ogg", ".flac", ".m4a"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".vite", "coverage"]);
const RASTER_ALLOWED_PREFIXES = ["docs/screens/", "docs/screenshots/"];
const MOTION_ALLOWED_PREFIX = "docs/demo/";
/** The only file allowed to contain SVG markup, because it generates the champion glyphs at runtime. Every other check still applies to it. */
const GENERATOR_ALLOWLIST = new Set(["src/synth/glyph.ts"]);
/**
 * The only files skipped by the real-world-name check, and only by that check: the deny-list itself and the two tests that must quote
 * names (to prove the guard fires, and to assert the synthetic roster contains none). Every other check still applies to them.
 */
const NAME_CHECK_EXEMPT = new Set(["scripts/guard-rules.mjs", "tests/guards.test.ts", "tests/synth.test.ts"]);
const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".html", ".css", ".json", ".md", ".yml", ".yaml", ".txt", ".xml", ".iml",
  ".csv", ".tsv", ".jsonl", ".ndjson", ".sh",
]);

function parseRoot(argv) {
  const i = argv.indexOf("--root");
  return resolve(i >= 0 && argv[i + 1] ? argv[i + 1] : process.cwd());
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(join(dir, entry.name));
    } else if (entry.isFile()) {
      yield join(dir, entry.name);
    }
  }
}

function scan(root) {
  const violations = [];
  let scanned = 0;
  for (const abs of walk(root)) {
    const rel = relative(root, abs).split(sep).join("/");
    const ext = extOf(rel);
    scanned++;
    if (GRID_FOLDERS.some((p) => rel.startsWith(p) || rel.includes("/" + p))) continue; // git-ignored local data; data-guard checks git
    if (GRID_FILENAME.test(rel.slice(rel.lastIndexOf("/") + 1))) {
      violations.push(`${rel}: file name matches *grid*.json / *grid*.jsonl / *grid*.csv (keep GRID data under .local-data/, never in the project tree)`);
      continue;
    }
    if (RASTER.has(ext) && !RASTER_ALLOWED_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
      violations.push(`${rel}: raster image outside docs/screens/ or docs/screenshots/`);
      continue;
    }
    if (MOTION.has(ext) && !rel.startsWith(MOTION_ALLOWED_PREFIX)) {
      violations.push(`${rel}: video/audio outside docs/demo/`);
      continue;
    }
    if (ext === ".svg") {
      violations.push(`${rel}: static SVG file (glyphs must be generated in code)`);
      continue;
    }
    if (rel.startsWith("dist/")) continue; // build output: bundled generator code legitimately contains SVG markup
    if (!TEXT_EXT.has(ext)) continue;
    if (statSync(abs).size > MAX_TEXT_SCAN_BYTES) {
      violations.push(`${rel}: text file larger than 2 MB cannot be scanned; split it or keep it out of the project`);
      continue;
    }
    const text = readFileSync(abs, "utf8");
    if (!GENERATOR_ALLOWLIST.has(rel) && /<svg[\s>]/i.test(text)) violations.push(`${rel}: inline SVG markup outside the glyph generator`);
    if (/data:image\//i.test(text)) violations.push(`${rel}: data:image URI`);
    if (/url\(\s*['"]?[^)'"]+\.(png|jpe?g|webp|gif|ico|svg)/i.test(text)) violations.push(`${rel}: image url() reference`);
    if (NAME_CHECK_EXEMPT.has(rel)) continue;
    for (const hit of restrictedNames(text)) violations.push(`${rel}: contains ${hit}`);
  }
  violations.push(...mediaManifestViolations(root));
  return { violations, scanned };
}

{
  const root = parseRoot(process.argv.slice(2));
  const { violations, scanned } = scan(root);
  if (violations.length > 0) {
    console.error(`ip-scan: FAIL (${violations.length} violation(s), ${scanned} files scanned)`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log(`ip-scan: OK (${scanned} files scanned: no stray raster/video, no static SVG, no restricted real-world names, no *grid* data files, media pinned by hash)`);
}
