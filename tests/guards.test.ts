import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPTS = resolve(process.cwd(), "scripts");
// Built by concatenation so this test file itself contains no SVG markup, data URI or image url() for ip-scan to flag (no exemption needed).
const SVG_OPEN = "<" + "svg";
const DATA_URI = "data:" + "image/png;base64,AAAA";
const CSS_IMG = "ur" + "l(img/hero.png)";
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
      "docs/media-manifest.json": JSON.stringify({ files: { "docs/screens/board.png": { sha256: createHash("sha256").update("not-really-a-png").digest("hex"), bytes: 16 } } }),
    });
    const res = run("ip-scan.mjs", root);
    expect(res.code).toBe(0);
  });

  it("allows a pinned screenshot under docs/screenshots and fails when it is unpinned", () => {
    const pinned = {
      "docs/screenshots/after/board.png": "png-bytes",
      "docs/media-manifest.json": JSON.stringify({
        files: { "docs/screenshots/after/board.png": { sha256: createHash("sha256").update("png-bytes").digest("hex"), bytes: 9 } },
      }),
    };
    expect(run("ip-scan.mjs", makeProject(pinned)).code).toBe(0);
    const unpinned = run("ip-scan.mjs", makeProject({ "docs/screenshots/after/board.png": "png-bytes", "docs/media-manifest.json": JSON.stringify({ files: {} }) }));
    expect(unpinned.code).toBe(1);
    expect(unpinned.out).toContain("docs/screenshots/after/board.png: media file not pinned");
  });

  it("fails on raster images outside docs/screens", () => {
    for (const name of ["a.png", "a.jpg", "a.jpeg", "a.webp", "a.gif", "favicon.ico"]) {
      const root = makeProject({ [`public/${name}`]: "x" });
      const res = run("ip-scan.mjs", root);
      expect(res.code, name).toBe(1);
      expect(res.out).toContain(name);
    }
  });

  it("fails on static SVG files and on inline SVG markup outside the generator", () => {
    expect(run("ip-scan.mjs", makeProject({ "src/icon.svg": `${SVG_OPEN}/>` })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/Logo.tsx": `export const L = () => ${SVG_OPEN} />;` })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/a.css": `a{background:${CSS_IMG}}` })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "src/a.ts": `const u='${DATA_URI}'` })).code).toBe(1);
  });

  it("allows generated SVG markup only in src/synth/glyph.ts", () => {
    const root = makeProject({ "src/synth/glyph.ts": `export const s = '${SVG_OPEN}></svg>';` });
    expect(run("ip-scan.mjs", root).code).toBe(0);
    // the glyph generator is exempt from the SVG check only: a data URI there still fails
    expect(run("ip-scan.mjs", makeProject({ "src/synth/glyph.ts": `export const s = '${DATA_URI}';` })).code).toBe(1);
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

function gitRepo(files: Record<string, string>, opts: { gitignore?: string; force?: string[] } = {}): string {
  const root = makeProject({ ".gitignore": opts.gitignore ?? "", ...files });
  execFileSync("git", ["init", "-q"], { cwd: root });
  if (opts.force && opts.force.length > 0) execFileSync("git", ["add", "-f", ...opts.force], { cwd: root });
  return root;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("data-guard: *grid* data file names (fixtures, any depth, any case)", () => {
  const BAD_NAMES = [
    "grid.json",
    "grid_series.json",
    "my-grid-export.JSON",
    "src/data/series_grid.json",
    "a/b/c/GridStats.csv",
    "grid.csv",
    "gridfinals.jsonl",
    "grid-dump.ndjson",
    "grid_2026.tsv",
    "grid-series.json.gz",
    "export_grid.csv.zip",
  ];

  it("exits 1 and names the file for every *grid*.json / *grid*.csv variant that would be committed", () => {
    for (const name of BAD_NAMES) {
      const res = run("data-guard.mjs", gitRepo({ [name]: "x" }));
      expect(res.code, name).toBe(1);
      expect(res.out, name).toContain(name);
      // .jsonl / .zst are already rejected by their extension rule, which reports first
      if (!/\.(jsonl|zst)$/i.test(name)) expect(res.out, name).toContain("*grid*");
    }
  });

  it("still exits 1 when such a file is force-added even though .gitignore lists the pattern", () => {
    for (const name of ["data_grid.json", "grid.csv", "grid.jsonl"]) {
      const root = gitRepo({ [name]: "x" }, { gitignore: "*grid*.json\n*grid*.csv\n*grid*.jsonl\n", force: [name] });
      expect(run("data-guard.mjs", root).code, name).toBe(1);
    }
  });

  it("exits 0 for those names when they are git-ignored and not committed, and for look-alike names that are not data files", () => {
    const ignored = gitRepo(
      { "src/a.ts": "x", "grid.json": "{}", "x/grid.csv": "a", "grid.jsonl": "{}" },
      { gitignore: "*grid*.json\n*grid*.csv\n*grid*.jsonl\n" }
    );
    expect(run("data-guard.mjs", ignored).code).toBe(0);
    const lookalikes = gitRepo({ "src/ui/Grid.tsx": "x", "docs/gridlock-notes.md": "x", "data-grid.ts": "x", "src/synth/roster_seed.json": "{\"teams\":[\"Ember Covenant\"]}" });
    expect(run("data-guard.mjs", lookalikes).code).toBe(0);
  });

  it("exits 0 on a clean project with ordinary json/csv", () => {
    const root = gitRepo({ "package.json": "{}", "tsconfig.json": "{}", "src/a.ts": "x", "docs/notes.csv": "a,b\n1,2\n", "fixtures/teams.json": "[{\"name\":\"Ember Covenant\"}]" });
    const res = run("data-guard.mjs", root);
    expect(res.code).toBe(0);
    expect(res.out).toContain("data-guard: OK");
  });
});

describe("data-guard: content of data files", () => {
  it("fails on forbidden fields in JSON, JSONL-less ndjson and CSV headers", () => {
    for (const field of ["puuid", "summonerName", "riot_id", "accountId", "gridSeriesId", "real_name", "steamId"]) {
      const json = run("data-guard.mjs", gitRepo({ "fixtures/players.json": `[{"${field}": "x"}]` }));
      expect(json.code, field).toBe(1);
      expect(json.out).toContain(field);
      const csv = run("data-guard.mjs", gitRepo({ "fixtures/players.csv": `id,${field},role\n1,x,top\n` }));
      expect(csv.code, `csv ${field}`).toBe(1);
    }
  });

  it("does not flag longer identifiers that merely contain a forbidden word", () => {
    const root = gitRepo({ "fixtures/ok.json": '[{"puuidish": 1, "accountIdentifierless": 2}]' });
    expect(run("data-guard.mjs", root).code).toBe(0);
  });

  it("fails on restricted real-world player and team names in data files, and passes with fictional ones", () => {
    for (const text of ["Faker", "Chovy", "Fnatic", "Team Liquid", "Gen.G", "Ahri"]) {
      const res = run("data-guard.mjs", gitRepo({ "fixtures/roster.json": `[{"name":"${text}"}]` }));
      expect(res.code, text).toBe(1);
      expect(res.out, text).toContain(text);
    }
    expect(run("data-guard.mjs", gitRepo({ "fixtures/roster.json": '[{"name":"Vorgath"},{"name":"Ember Covenant"}]' })).code).toBe(0);
  });

  it("fails on GRID API markers and on oversized data files", () => {
    expect(run("data-guard.mjs", gitRepo({ "fixtures/cfg.json": '{"url":"https://api.grid.gg/x"}' })).code).toBe(1);
    expect(run("data-guard.mjs", gitRepo({ "fixtures/cfg.json": '{"key":"GRID_API_KEY"}' })).code).toBe(1);
    const big = gitRepo({ "fixtures/rows.csv": `a,b\n${"1,2\n".repeat(300_000)}` });
    const res = run("data-guard.mjs", big);
    expect(res.code).toBe(1);
    expect(res.out).toContain("larger than 1 MiB");
  });
});

describe("ip-scan: *grid* names, restricted names and unscannable files", () => {
  it("fails on *grid*.json / *grid*.csv anywhere outside the ignored local folders, and passes inside them", () => {
    for (const name of ["grid.json", "a/grid-stats.csv", "src/GRID_dump.jsonl", "export.grid.json"]) {
      const res = run("ip-scan.mjs", makeProject({ [name]: "x" }));
      expect(res.code, name).toBe(1);
      expect(res.out, name).toContain(name);
    }
    for (const name of [".local-data/grid.json", "data/grid/series.csv", "grid-data/a.jsonl"]) {
      expect(run("ip-scan.mjs", makeProject({ [name]: "x" })).code, name).toBe(0);
    }
  });

  it("fails on real Riot champion names, pro player handles and team names in code, docs and tests; passes with fictional names", () => {
    const cases: [string, string, string][] = [
      ["src/a.ts", "const c = 'Yasuo';", "Yasuo"],
      ["docs/a.md", "We drafted Lee Sin and Kai'Sa.", "Lee Sin"],
      ["tests/x.test.ts", "expect(name).toBe('Jinx')", "Jinx"],
      ["src/a.ts", "// scouting Faker", "Faker"],
      ["README.md", "Rematch of Fnatic vs Team Liquid", "Fnatic"],
      ["src/data.json", '{"team":"Gen.G"}', "Gen.G"],
    ];
    for (const [file, text, needle] of cases) {
      const res = run("ip-scan.mjs", makeProject({ [file]: text }));
      expect(res.code, `${file} ${needle}`).toBe(1);
      expect(res.out).toContain(needle);
    }
    const ok = makeProject({ "src/a.ts": "const c = 'Vorgath'; // Iron Fang, Ember Covenant", "README.md": "Vorgath and Void Sentinels", "docs/b.md": "Ashen vs Garenic" });
    expect(run("ip-scan.mjs", ok).code).toBe(0);
  });

  it("matches whole words only (no false positive inside longer words)", () => {
    const root = makeProject({ "src/a.ts": "const Jinxed = 1; const Fakerish = 2; const Thresholds = 3; const Garenic = 4;" });
    expect(run("ip-scan.mjs", root).code).toBe(0);
  });

  it("exempts nobody from the SVG, data URI and image url() checks: not tests, not the guard scripts, not the guard tests", () => {
    const files = ["tests/any.test.ts", "tests/synth.test.ts", "tests/guards.test.ts", "scripts/ip-scan.mjs", "scripts/data-guard.mjs", "scripts/guard-rules.mjs"];
    for (const f of files) {
      expect(run("ip-scan.mjs", makeProject({ [f]: `const s = '${SVG_OPEN} width=1>';` })).code, `svg in ${f}`).toBe(1);
      expect(run("ip-scan.mjs", makeProject({ [f]: `const s = '${DATA_URI}';` })).code, `data uri in ${f}`).toBe(1);
      expect(run("ip-scan.mjs", makeProject({ [f]: `const s = '${CSS_IMG}';` })).code, `url() in ${f}`).toBe(1);
    }
  });

  it("the real-world-name check skips exactly three files (the deny-list and the two tests that quote it) and nothing else", () => {
    for (const f of ["scripts/guard-rules.mjs", "tests/guards.test.ts", "tests/synth.test.ts"]) {
      expect(run("ip-scan.mjs", makeProject({ [f]: "// Faker, Yasuo and Fnatic are quoted on purpose" })).code, f).toBe(0);
    }
    for (const f of ["scripts/ip-scan.mjs", "scripts/data-guard.mjs", "scripts/media-manifest.mjs", "tests/other.test.ts", "tests/guards.test.tsx"]) {
      expect(run("ip-scan.mjs", makeProject({ [f]: "// Faker is not allowed here" })).code, f).toBe(1);
    }
  });

  it("refuses text files over 2 MB instead of silently skipping them", () => {
    const root = makeProject({ "src/big.json": `[${'"a",'.repeat(600_000)}"b"]` });
    const res = run("ip-scan.mjs", root);
    expect(res.code).toBe(1);
    expect(res.out).toContain("larger than 2 MB");
  });

  it("refuses video outside docs/demo and scans yaml/txt/csv too", () => {
    expect(run("ip-scan.mjs", makeProject({ "public/a.mp4": "x" })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ "notes.txt": "Faker" })).code).toBe(1);
    expect(run("ip-scan.mjs", makeProject({ ".github/workflows/x.yml": "name: Fnatic" })).code).toBe(1);
  });
});

describe("ip-scan: media manifest (reviewed media pinned by hash)", () => {
  const manifest = (files: Record<string, string>, extra: Record<string, { sha256: string; bytes: number }> = {}) =>
    JSON.stringify({
      files: {
        ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { sha256: sha(v), bytes: Buffer.byteLength(v) }])),
        ...extra,
      },
    });

  it("passes when every screenshot and video is pinned and unchanged", () => {
    const media = { "docs/screens/a.png": "png-bytes", "docs/screenshots/after/b.png": "png-bytes", "docs/demo/d.mp4": "mp4-bytes" };
    expect(run("ip-scan.mjs", makeProject({ ...media, "docs/media-manifest.json": manifest(media) })).code).toBe(0);
  });

  it("fails on an unpinned screenshot, a changed screenshot and a missing manifest", () => {
    const media = { "docs/screens/a.png": "png-bytes" };
    const unpinned = run("ip-scan.mjs", makeProject({ ...media, "docs/screens/new.png": "z", "docs/media-manifest.json": manifest(media) }));
    expect(unpinned.code).toBe(1);
    expect(unpinned.out).toContain("docs/screens/new.png: media file not pinned");
    const changed = run("ip-scan.mjs", makeProject({ "docs/screens/a.png": "tampered", "docs/media-manifest.json": manifest(media) }));
    expect(changed.code).toBe(1);
    expect(changed.out).toContain("content changed since it was reviewed");
    const noManifest = run("ip-scan.mjs", makeProject(media));
    expect(noManifest.code).toBe(1);
    expect(noManifest.out).toContain("docs/media-manifest.json: missing");
  });

  it("fails when the manifest lists a file that is gone or is not valid JSON", () => {
    const gone = run("ip-scan.mjs", makeProject({ "docs/screens/a.png": "x", "docs/media-manifest.json": manifest({ "docs/screens/a.png": "x" }, { "docs/screens/b.png": { sha256: "0", bytes: 1 } }) }));
    expect(gone.code).toBe(1);
    expect(gone.out).toContain("docs/screens/b.png: listed");
    const bad = run("ip-scan.mjs", makeProject({ "docs/screens/a.png": "x", "docs/media-manifest.json": "{nope" }));
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("invalid JSON");
  });
});

describe("the real repository passes both guards", () => {
  it("ip-scan and data-guard exit 0 on this project", () => {
    const here = resolve(process.cwd());
    expect(run("ip-scan.mjs", here).code).toBe(0);
    expect(run("data-guard.mjs", here).code).toBe(0);
    const manifestCheck = spawnSync(process.execPath, [join(SCRIPTS, "media-manifest.mjs"), "--root", here], { encoding: "utf8" });
    expect(manifestCheck.status).toBe(0);
  });
});
