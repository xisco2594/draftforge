#!/usr/bin/env node
/**
 * DraftForge data guard (spec section 4): proprietary GRID data must never be committed.
 * Inspects what git tracks or would track (tracked + untracked-but-not-ignored files).
 * Fails (exit 1) on files under data/grid/, grid-data/, .local-data/, stl-hackathon-2026-grid-starter/
 * or with extensions .zst .jsonl .parquet .sqlite .duckdb. Exit 2 when git itself fails.
 * Usage: node scripts/data-guard.mjs [--root <dir>]
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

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
  if (FORBIDDEN_PREFIXES.some((p) => lower.startsWith(p) || lower.includes("/" + p))) {
    bad.push(`${f}: inside a GRID data folder`);
  } else if (FORBIDDEN_EXT.some((e) => lower.endsWith(e))) {
    bad.push(`${f}: forbidden data extension`);
  }
}

if (bad.length > 0) {
  console.error(`data-guard: FAIL (${bad.length} forbidden file(s) tracked or committable)`);
  for (const b of bad) console.error(`  - ${b}`);
  process.exit(1);
}
console.log(`data-guard: OK (${files.length} tracked/committable files, none are GRID data)`);
