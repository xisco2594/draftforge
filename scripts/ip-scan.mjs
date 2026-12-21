#!/usr/bin/env node
/**
 * DraftForge IP scan (spec section 4, anti-copyright).
 * Fails (exit 1) when the project contains:
 *  - raster images (.png .jpg .jpeg .webp .gif .ico) outside docs/screens/
 *  - static .svg files (champion glyphs must be generated in code by src/synth/glyph.ts)
 *  - inline <svg markup, data:image URIs or image url() references in source files
 *    outside the explicit allow-list of generator files
 * Usage: node scripts/ip-scan.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const RASTER = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".vite", "coverage"]);
const RASTER_ALLOWED_PREFIX = "docs/screens/";
/** Source files that are allowed to contain SVG markup because they generate it at runtime. */
const GENERATOR_ALLOWLIST = new Set(["src/synth/glyph.ts"]);
/** Static files explicitly allowed to exist (none at the moment). */
const STATIC_FILE_ALLOWLIST = new Set([]);
const TEXT_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".html", ".css", ".json", ".md"]);
/** Files that only talk about these patterns (the scanner itself and its tests). */
const SELF_ALLOWLIST = new Set(["scripts/ip-scan.mjs", "tests/guards.test.ts"]);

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

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
}

function scan(root) {
  const violations = [];
  let scanned = 0;
  for (const abs of walk(root)) {
    const rel = relative(root, abs).split(sep).join("/");
    const ext = extOf(rel);
    scanned++;
    if (STATIC_FILE_ALLOWLIST.has(rel)) continue;
    if (RASTER.has(ext) && !rel.startsWith(RASTER_ALLOWED_PREFIX)) {
      violations.push(`${rel}: raster image outside docs/screens/`);
      continue;
    }
    if (ext === ".svg") {
      violations.push(`${rel}: static SVG file (glyphs must be generated in code)`);
      continue;
    }
    if (rel.startsWith("dist/")) continue; // build output: bundled generator code legitimately contains SVG markup
    if (!TEXT_EXT.has(ext) || SELF_ALLOWLIST.has(rel) || GENERATOR_ALLOWLIST.has(rel)) continue;
    if (statSync(abs).size > 2_000_000) continue;
    const text = readFileSync(abs, "utf8");
    if (!rel.startsWith("tests/") && /<svg[\s>]/i.test(text)) violations.push(`${rel}: inline <svg markup outside generator allow-list`);
    if (/data:image\//i.test(text)) violations.push(`${rel}: data:image URI`);
    if (/url\(\s*['"]?[^)'"]+\.(png|jpe?g|webp|gif|ico|svg)/i.test(text)) violations.push(`${rel}: image url() reference`);
  }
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
  console.log(`ip-scan: OK (${scanned} files scanned, no raster images outside docs/screens, no static SVGs)`);
}
