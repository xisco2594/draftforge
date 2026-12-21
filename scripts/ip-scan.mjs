#!/usr/bin/env node
/**
 * DraftForge IP scan (spec section 4, anti-copyright).
 * Fails (exit 1) when the project contains:
 *  - raster images (.png .jpg .jpeg .webp .gif .ico) outside docs/screens/, or video/audio outside docs/demo/
 *  - static .svg files (champion glyphs must be generated in code by src/synth/glyph.ts)
 *  - inline <svg markup, data:image URIs or image url() references in text files outside the explicit allow-lists
 *  - real Riot champion names, professional player handles or team names in any text file (deny-list in scripts/guard-rules.mjs)
 *  - *grid*.json / *grid*.jsonl / *grid*.csv files anywhere outside the git-ignored local data folders
 *  - text files too large to scan (> 2 MB) outside dist/
 *  - media (docs/screens, docs/demo) that is not pinned by hash in docs/media-manifest.json, or whose hash changed
 * Usage: node scripts/ip-scan.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { GRID_FILENAME, GRID_FOLDERS, MAX_TEXT_SCAN_BYTES, extOf, mediaManifestViolations, restrictedNames } from "./guard-rules.mjs";

const RASTER = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico"]);
const MOTION = new Set([".mp4", ".webm", ".mov", ".avi", ".mkv", ".m4v", ".mp3", ".wav", ".ogg", ".flac", ".m4a"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".vite", "coverage"]);
const RASTER_ALLOWED_PREFIX = "docs/screens/";
const MOTION_ALLOWED_PREFIX = "docs/demo/";
/** Source files that are allowed to contain SVG markup because they generate it at runtime. */
const GENERATOR_ALLOWLIST = new Set(["src/synth/glyph.ts"]);
/** Tests that assert on generated SVG markup (inline <svg text allowed there only). */
const SVG_TEST_ALLOWLIST = new Set(["tests/synth.test.ts"]);
/** Tests that assert the synthetic roster contains none of the real names (a negative check), so they must quote them. */
const RESTRICTED_NAME_TEST_ALLOWLIST = new Set(["tests/synth.test.ts"]);
/** Static files explicitly allowed to exist (none at the moment). */
const STATIC_FILE_ALLOWLIST = new Set([]);
const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".html", ".css", ".json", ".md", ".yml", ".yaml", ".txt", ".xml", ".iml",
  ".csv", ".tsv", ".jsonl", ".ndjson", ".sh",
]);
/** Files that only talk about these patterns (the scanners, their deny-lists and their tests). */
const SELF_ALLOWLIST = new Set(["scripts/ip-scan.mjs", "scripts/data-guard.mjs", "scripts/guard-rules.mjs", "tests/guards.test.ts"]);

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
    if (STATIC_FILE_ALLOWLIST.has(rel)) continue;
    if (GRID_FOLDERS.some((p) => rel.startsWith(p) || rel.includes("/" + p))) continue; // git-ignored local data; data-guard checks git
    if (GRID_FILENAME.test(rel.slice(rel.lastIndexOf("/") + 1))) {
      violations.push(`${rel}: file name matches *grid*.json / *grid*.jsonl / *grid*.csv (keep GRID data under .local-data/, never in the project tree)`);
      continue;
    }
    if (RASTER.has(ext) && !rel.startsWith(RASTER_ALLOWED_PREFIX)) {
      violations.push(`${rel}: raster image outside docs/screens/`);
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
    if (!TEXT_EXT.has(ext) || SELF_ALLOWLIST.has(rel)) continue;
    if (statSync(abs).size > MAX_TEXT_SCAN_BYTES) {
      violations.push(`${rel}: text file larger than 2 MB cannot be scanned; split it or keep it out of the project`);
      continue;
    }
    const text = readFileSync(abs, "utf8");
    if (!GENERATOR_ALLOWLIST.has(rel) && !SVG_TEST_ALLOWLIST.has(rel) && /<svg[\s>]/i.test(text)) violations.push(`${rel}: inline <svg markup outside generator allow-list`);
    if (!GENERATOR_ALLOWLIST.has(rel) && /data:image\//i.test(text)) violations.push(`${rel}: data:image URI`);
    if (/url\(\s*['"]?[^)'"]+\.(png|jpe?g|webp|gif|ico|svg)/i.test(text)) violations.push(`${rel}: image url() reference`);
    if (RESTRICTED_NAME_TEST_ALLOWLIST.has(rel)) continue;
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
