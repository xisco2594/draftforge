#!/usr/bin/env node
/**
 * DraftForge data guard (spec section 4): proprietary GRID data must never be committed.
 * Inspects what git tracks or would track (tracked + untracked-but-not-ignored files) and fails (exit 1) on:
 *  - files under data/grid/, grid-data/, .local-data/, stl-hackathon-2026-grid-starter/
 *  - extensions .zst .jsonl .parquet .sqlite .duckdb
 *  - file names matching *grid*.json, *grid*.jsonl, *grid*.csv (also ndjson/tsv and compressed variants), at any depth, any case
 *  - data files (.json .jsonl .ndjson .csv .tsv, outside package/tsconfig files) that contain forbidden fields
 *    (account / riot / GRID identifiers), GRID API markers or real professional player or team names
 *  - data files larger than 1 MiB (an unreviewed dataset dump)
 * Exit 2 when git itself fails. Usage: node scripts/data-guard.mjs [--root <dir>]
 * The deny-lists live in scripts/guard-rules.mjs. This is a tripwire for accidents, not proof that data is synthetic.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  DATA_EXT,
  DATA_FILE_ALLOWLIST,
  GRID_FILENAME,
  MAX_DATA_FILE_BYTES,
  extOf,
  forbiddenContent,
  restrictedNames,
} from "./guard-rules.mjs";

const FORBIDDEN_PREFIXES = ["data/grid/", "grid-data/", ".local-data/", "stl-hackathon-2026-grid-starter/"];
const FORBIDDEN_EXT = [".zst", ".jsonl", ".parquet", ".sqlite", ".duckdb"];

const argv = process.argv.slice(2);
const i = argv.indexOf("--root");
const root = resolve(i >= 0 && argv[i + 1] ? argv[i + 1] : process.cwd());

let files;
try {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  files = out.split("\0").filter(Boolean);
} catch (err) {
  console.error(`data-guard: cannot run git ls-files in ${root}: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
}

const bad = [];
for (const f of files) {
  const lower = f.toLowerCase().replace(/\\/g, "/");
  const base = lower.slice(lower.lastIndexOf("/") + 1);
  if (FORBIDDEN_PREFIXES.some((p) => lower.startsWith(p) || lower.includes("/" + p))) {
    bad.push(`${f}: inside a GRID data folder`);
    continue;
  }
  if (FORBIDDEN_EXT.some((e) => lower.endsWith(e))) {
    bad.push(`${f}: forbidden data extension`);
    continue;
  }
  if (GRID_FILENAME.test(base)) {
    bad.push(`${f}: file name matches *grid*.json / *grid*.jsonl / *grid*.csv`);
    continue;
  }
  if (DATA_EXT.has(extOf(lower)) && !DATA_FILE_ALLOWLIST.has(lower)) {
    const abs = join(root, f);
    if (!existsSync(abs)) continue; // deleted but still listed
    const size = statSync(abs).size;
    if (size > MAX_DATA_FILE_BYTES) {
      bad.push(`${f}: data file larger than 1 MiB (${size} bytes); datasets must not be committed`);
      continue;
    }
    const text = readFileSync(abs, "utf8");
    for (const hit of [...forbiddenContent(text), ...restrictedNames(text)]) bad.push(`${f}: data file contains ${hit}`);
  }
}

if (bad.length > 0) {
  console.error(`data-guard: FAIL (${bad.length} problem(s) in tracked or committable files)`);
  for (const b of bad) console.error(`  - ${b}`);
  process.exit(1);
}
console.log(`data-guard: OK (${files.length} tracked/committable files; no GRID folders, extensions, *grid* data names, forbidden fields or restricted names)`);
