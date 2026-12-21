import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPTS = resolve(process.cwd(), "scripts");
const tmpDirs: string[] = [];

function makeProject(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "df-guard-"));
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return dir;
}

function run(script: string, root: string) {
  const res = spawnSync(process.execPath, [join(SCRIPTS, script), "--root", root], { encoding: "utf8" });
  return { code: res.status, out: res.stdout + res.stderr };
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("scripts/ip-scan.mjs", () => {
  it("passes on a clean project and allows screenshots under docs/screens", () => {
    const root = makeProject({
      "src/App.tsx": "export const x = 1;\n",
      "docs/screens/board.png": "not-really-a-png",
    });
    const res = run("ip-scan.mjs", root);
    expect(res.code).toBe(0);
  });

  it("fails on raster images outside docs/screens", () => {
    for (const name of ["a.png", "a.jpg", "a.jpeg", "a.webp", "a.gif", "favicon.ico"]) {
      const root = makeProject({ [`public/${name}`]: "x" });
      const res = run("ip-scan.mjs", root);
      expect(res.code, name).toBe(1);
      expect(res.out).toContain(name);
    }
  });

  it("fails on static SVG files and on inline <svg markup outside the generator", () => {
    expect(run("ip-scan.mjs", makeProject({ "src/icon.svg": "<svg/>" })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/Logo.tsx": "export const L = () => <svg />;" })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/a.css": "a{background:url(img/hero.png)}" })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/a.ts": "const u='data:image/png;base64,AAAA'" })).code).toBe(1);
  });

  it("allows generated SVG markup only in src/synth/glyph.ts", () => {
    const root = makeProject({ "src/synth/glyph.ts": "export const s = '<svg></svg>';" });
    expect(run("ip-scan.mjs", root).code).toBe(0);
  });
});

describe("scripts/data-guard.mjs", () => {
  function gitProject(files: Record<string, string>, force: string[] = []): string {
    const root = makeProject({ ".gitignore": ".local-data/\n*.zst\n*.jsonl\n", ...files });
    execFileSync("git", ["init", "-q"], { cwd: root });
    if (force.length > 0) execFileSync("git", ["add", "-f", ...force], { cwd: root });
    return root;
  }

  it("passes when GRID-like files exist but are git-ignored", () => {
    const root = gitProject({
      "src/a.ts": "x",
      ".local-data/agg.json": "{}",
      "dump.jsonl": "{}",
      "series_1.jsonl.zst": "x",
    });
    const res = run("data-guard.mjs", root);
    expect(res.code).toBe(0);
  });

  it("fails when a forbidden file is force-added, or sits in a GRID folder and is not ignored", () => {
    const forced = gitProject({ ".local-data/agg.json": "{}", "series_1.jsonl.zst": "x" }, [
      ".local-data/agg.json",
      "series_1.jsonl.zst",
    ]);
    const r1 = run("data-guard.mjs", forced);
    expect(r1.code).toBe(1);
    expect(r1.out).toContain(".local-data/agg.json");
    expect(r1.out).toContain("series_1.jsonl.zst");

    const unignored = gitProject({ "data/grid/games.csv": "a,b", "x.parquet": "x", "y.sqlite": "x", "z.duckdb": "x" });
    const r2 = run("data-guard.mjs", unignored);
    expect(r2.code).toBe(1);
    expect(r2.out).toContain("data/grid/games.csv");
    expect(r2.out).toContain("x.parquet");
    expect(r2.out).toContain("y.sqlite");
    expect(r2.out).toContain("z.duckdb");
  });

  it("exits 2 (not 0) when the folder is not a git repository", () => {
    const root = makeProject({ "a.txt": "x" });
    expect(run("data-guard.mjs", root).code).toBe(2);
  });
});
