# DraftForge

**Live demo:** [https://xisco2594.github.io/draftforge/](https://xisco2594.github.io/draftforge/) (lowercase path; `/DraftForge/` returns 404).

**Feature map:** [docs/feature-map.md](docs/feature-map.md) is the demo-recording script: the main flows, literal labels, and click paths. Update it in the same pull request that changes a feature.

**DraftForge** turns a Best-of-3 / Best-of-5 **Fearless Draft** series into one evidence-backed plan: it tracks which champions each team has burned across games, measures remaining comfort pool pressure per role, surfaces opponent tendencies with sample sizes (`n`) and 95% Wilson confidence intervals, and simulates *"What if I ban X in Game 1?"* scenarios.

## Synthetic-First & GRID Data Guard

- **100% Synthetic Public Mode:** All 60 champions, 8 teams, 40 players, and geometric SVG glyphs in this repository are completely fictional and deterministically generated from a fixed PRNG seed. Zero Riot Games / League of Legends assets, icons, or names are included.
- **Strict GRID Data Guard:** Proprietary GRID esports datasets must **never** be committed to git or deployed publicly. `.gitignore` explicitly blocks `data/grid/`, `grid-data/`, `.local-data/`, `*grid*.json`, `*grid*.jsonl`, `*.zst`, `*.jsonl`, `*.parquet`, `*.sqlite`, and `*.duckdb`.

## Draft Edge: read this before using it

**Draft Edge is an exploratory heuristic index (0-100), not a calibrated probability and not a demonstrated predictive advantage.**

- The six weights are hand-set round numbers. They were never fitted to outcome data.
- On the only data this repository ships (the synthetic pack, seed 20261221: 120 series, 433 completed games) its Brier score is **0.2547** on all games and **0.2592** on the fixed holdout (107 games). The baseline "always say 0.5" scores **0.2500**. **The index does not beat the baseline** (Brier skill -0.019 and -0.037; lower Brier is better).
- That is expected here, because in the synthetic pack the winner is drawn independently of draft quality, so there is nothing to find. It also means this repository contains **no evidence at all** that the index predicts real matches, and none that it does not: it has never been tested on real data.
- Do not read the number as "Blue has X% to win", do not use it to take decisions that matter, and do not present it as an edge. Use it as a transparent breakdown of a draft (comfort, tendency, synergy, pool pressure, meta, side), with every term visible.
- Reproduce the numbers with `npm run eval:edge`; method, limits and what real validation would need are in [docs/DRAFT_EDGE_METHODOLOGY.md](docs/DRAFT_EDGE_METHODOLOGY.md).

## Architecture

### Block 1: pure engine + synthetic generator

- `src/engine/fearless.ts` — Pure Fearless Draft Bo1/Bo3/Bo5 state machine (`shared` hard Fearless, `per_team` soft Fearless, `off`). The draft order must be exactly 20 slots (10 bans + 10 picks, 5 + 5 per side, phases ban1 > pick1 > ban2 > pick2); `validateGameActions` and `validateSeriesState` reject duplicates, wrong side/action/order, unknown champions or roles, Fearless lock violations, wrong game counts for the format, winners on incomplete drafts and games after the series is decided. Undo/redo keeps the current game consistent.
- `src/engine/stats.ts` — 95% Wilson score intervals, small-sample flag (`n < 8`), opponent pick/ban tendencies, G1 vs G3+ shifts.
- `src/engine/poolPressure.ts` — Per-role comfort pool depletion with `healthy` / `warning` / `critical` alerts (alert at <= 3 viable).
- `src/engine/whatIf.ts` — "What if we ban X in G1?": deterministic pool trajectory + conditional history. With `n < 8` it returns `"insufficient sample"` and **no recommendation**.
- `src/engine/draftEdge.ts` — Draft Edge: a **heuristic composite index (0-100), not a win probability**. Six hand-set, fully visible contributions (player comfort via a one-to-one pick/player matching, opponent tendency, archetype synergy, pool pressure, meta tier, side offset). Weights are not fitted or calibrated; see [docs/DRAFT_EDGE_METHODOLOGY.md](docs/DRAFT_EDGE_METHODOLOGY.md) for the method, its limits and the reproducible Brier-score check (`npm run eval:edge`).
- `src/synth/` — Deterministic PRNG, 60 fictional champions, 8 fictional teams, planted signals, generated geometric SVG glyphs, Fearless-compliant series simulator.

### Block 2: SPA (hash-routed, no backend)

| View (`#/route`) | Requirement | What it does |
|---|---|---|
| `#/board` | M1 | Bo1/Bo3/Bo5, Fearless shared/per_team/off, Blue vs Red, bans/picks per game, visible Fearless locks, Undo/Redo (Ctrl+Z / Ctrl+Y), Save/Load series JSON (replayed through the engine on load) |
| `#/pool` | M2 | Viable champions left per team and role, pressure bars, alert when <= 3 viable |
| `#/tendencies` | M3 | Rival tendencies by patch/side/phase/role with n, 95% Wilson interval and an evidence drawer of supporting synthetic series |
| `#/whatif` | M4 | What-if ban simulator; blocks the recommendation and shows "insufficient sample" when n < 8 |
| `#/edge` | M5 | Draft Edge heuristic index with contribution bars, the fixed label "Model on synthetic data", a "Not calibrated" badge and the method/limits panel |
| `#/report` | M6 | Match-Prep Report: Markdown, printable HTML and JSON (download + preview) |
| `#/data` | M6 | DF v1 importer (JSON/CSV, strict zod validation with line-by-line errors) and a way back to the synthetic dataset |

`src/app/` holds the pure reducer/selectors, `src/io/` the DF v1 and series-file schemas (zod), `src/report/` the report builder, `src/ui/` the React views. The official Riot legal notice is rendered by the app shell in every view and in every export.

### DF v1 format

CSV header: `series_id,game_no,patch,blue_team,red_team,winner_side,order,side,action,champion,role` (one row per draft action). JSON: `{ "schema": "draftforge/v1", "fearless_mode": "shared", "champions": [...optional], "rows": [...] }` or a bare array of rows. Duplicate rows, order out of 1..20, repeated champions in a game, inconsistent game headers, missing games and Fearless violations are reported per line/row. Pools are derived from pick frequency per team and role. Use "Download sample" in the Data view for a valid example.

### Guards (anti-copyright, GRID data)

- `npm run check:guards` = `scripts/ip-scan.mjs` + `scripts/data-guard.mjs` (deny-lists and patterns in `scripts/guard-rules.mjs`).
- **`ip-scan`** walks the working tree (tracked or not; it skips `node_modules`, `.git`, `.vite`, `coverage` and the git-ignored local GRID folders) and fails on: raster images outside `docs/screens/` and `docs/screenshots/`; video/audio outside `docs/demo/`; static SVG files; inline SVG markup, `data:image` URIs and image `url()` references in scanned text files; real Riot champion names, professional player handles and team names from a fixed deny-list in scanned text files; `*grid*.json|jsonl|csv` files anywhere outside the git-ignored local folders; text files over 2 MB (no silent skipping); and any media under `docs/screens`, `docs/screenshots` or `docs/demo` that is not pinned by SHA-256 in `docs/media-manifest.json` (or whose hash changed).
  - What it does **not** do: it scans only the text extensions listed in `TEXT_EXT` (binary files other than the media types above are not inspected); it does not read the text of `dist/` (build output, whose bundle legitimately contains generated SVG markup; the file-type checks still apply there); and the name check is an exact-word deny-list, so a real name that is not on the list passes.
  - Exemptions, all of them: `src/synth/glyph.ts` may contain SVG markup (it generates the glyphs) but is checked for everything else; `scripts/guard-rules.mjs`, `tests/guards.test.ts` and `tests/synth.test.ts` skip only the real-name check (the first holds the deny-list, the other two must quote names to test the guard). The scanners, their other scripts and all other tests are scanned like any other file, and `tests/guards.test.ts` asserts both the exemptions and their limits.
- **`data-guard`** looks only at what git tracks or would track (tracked plus untracked-and-not-ignored files; ignored files are not read, but a force-added one is tracked and is caught) and fails on: anything under `data/grid/`, `grid-data/`, `.local-data/`; the extensions `.zst .jsonl .parquet .sqlite .duckdb`; file names matching `*grid*.json`, `*grid*.jsonl`, `*grid*.csv` (also ndjson/tsv and compressed variants, any depth, any case); data files (`.json .jsonl .ndjson .csv .tsv`) that contain forbidden fields (account / Riot / GRID identifiers), GRID API markers or real champion/player/team names; and data files over 1 MiB. The only data files it does not inspect are the root `package.json`, `package-lock.json` and `tsconfig.json` (project configuration). Exit codes: 0 clean, 1 violation, 2 git failure.
- These are tripwires for accidents and are tested with temporary fixtures (positive and negative, `tests/guards.test.ts`). They cannot prove that content is original: the media manifest pins what a human reviewed. `node scripts/media-manifest.mjs --write` re-pins media after review.
- `.githooks/pre-commit` runs both (enable with `git config core.hooksPath .githooks`).
- `vite.config.ts` uses `base: './'` so the build works from a sub-path.

## Run and verify locally

Requires Node.js 22 or newer.

```bash
npm ci
npm run dev            # Vite dev server
npx tsc --noEmit       # strict TypeScript check
npm test               # Vitest unit + fast-check property tests
npm run check:guards   # anti-copyright + GRID data guards (+ media manifest)
npm run build          # tsc --noEmit && vite build -> dist/
npm run smoke          # headless Chrome over dist/: 7 routes + 4 demo scenarios, console errors, no horizontal overflow at 390 px and 1440 px
npm run eval:edge      # reproducible Brier score of the Draft Edge index on the synthetic pack
npm run preview        # serve dist/ locally
```

`npm run check` runs typecheck, tests, guards, build and smoke in sequence. `npm run smoke` needs Chrome, Chromium or Edge (set `DRAFTFORGE_CHROME` to point at one; `SMOKE_REQUIRE_BROWSER=1` makes a missing browser an error, as in CI).

Verify the GRID `.gitignore` guard:

```bash
git check-ignore -v data/grid/sample.json
```

## Data: synthetic pack, DF v1 importer, optional local GRID use

- **Synthetic pack (default).** `src/synth/` generates a fictional dataset from a fixed PRNG seed: the same seed always gives the same 60 champions, 8 teams, 40 players and series history. Some tendencies are planted on purpose (for example a team that strongly bans one champion in the first ban phase) so the engine's statistics can be tested against a known signal. The numbers are not real match results and the Draft Edge model is not a prediction of real games; the UI labels it "Model on synthetic data".
- **DF v1 importer.** The Data view (`#/data`) imports JSON or CSV in the DraftForge v1 format described above, validated with zod. Parsing happens in the browser; there is no backend and imported data is not uploaded anywhere.
- **Optional local GRID use.** DraftForge ships no GRID data and has no GRID-specific loader. Someone who holds their own GRID data under its own terms can convert it locally to DF v1 and import it in their browser. Those files must stay outside git: the `.gitignore` entries, `scripts/data-guard.mjs` and `.githooks/pre-commit` exist to block them. Do not commit or deploy GRID data.

## Screenshots

All screenshots use the synthetic pack and are produced from the built app by `node scripts/capture-demo.mjs` (reproducible `?demo=` scenarios, see `src/app/demo.ts`). Judge before/after captures live in `docs/screenshots/before` and `docs/screenshots/after`. Hextech restyle captures live in `docs/screenshots/lol-before` and `docs/screenshots/lol-after`. They are pinned by hash in `docs/media-manifest.json`.

| | |
|---|---|
| ![Series Board, Game 2 with Fearless locks](docs/screens/board-game2-locks.png) | ![Pool Pressure](docs/screens/pool.png) |
| Series Board: Game 2 with Fearless locks | Pool Pressure: alert at 3 or fewer viable champions |
| ![Tendencies with Wilson intervals](docs/screens/tendencies-evidence.png) | ![What-if with insufficient sample](docs/screens/whatif-insufficient.png) |
| Tendency Panel: n and Wilson 95% intervals per row, evidence buttons | What-if Ban: "insufficient sample" when n < 8 |
| ![Draft Edge](docs/screens/edge.png) | ![Match-Prep Report](docs/screens/report.png) |
| Draft Edge: heuristic index and contribution breakdown | Match-Prep Report preview |
| ![Mobile board](docs/screens/mobile-board.png) | ![Mobile Draft Edge](docs/screens/mobile-edge.png) |
| Series Board at 390 px (phone emulation) | Draft Edge at 390 px |

A silent, captioned walkthrough (about 80 seconds, 1920x1080, synthetic data only) is in `docs/demo/draftforge-demo.mp4`. Its storyboard is `docs/demo/storyboard.json`; frames are captured with `node scripts/capture-demo.mjs --frames <dir>` and encoded with `node scripts/encode-demo.mjs --frames <dir>` (needs ffmpeg). The captions are drawn by ffmpeg over the frames; they are not part of the app.

## Continuous integration

- `.github/workflows/ci.yml`: on every push and pull request, Node 22, `npm ci`, `npx tsc --noEmit`, `npm test`, `npm run check:guards`, `npm run build`, `npm run smoke` (headless Chrome, required), plus `npm run eval:edge` (informational).
- `.github/workflows/pages.yml`: **manual only** (`workflow_dispatch`). GitHub Pages is enabled with source **GitHub Actions**. `main` is live at [https://xisco2594.github.io/draftforge/](https://xisco2594.github.io/draftforge/). The 21 Dec 2026 deploy failed because Pages was not enabled then (`Get Pages site failed`, HTTP 404). The build uses `base: './'`, so it works from a repository sub-path.
- Check the latest runs with `gh run list -R xisco2594/draftforge`.

## Hackathon compliance

[docs/HACKATHON_COMPLIANCE.md](docs/HACKATHON_COMPLIANCE.md) maps every requirement to its evidence and to the command that verifies it, and lists what cannot be verified from this repository (the official rules are not included).

## AI assistance

See [AI_SHOWCASE.md](./AI_SHOWCASE.md) for what was generated with a local model and how every result is verified deterministically, and [.junie/guidelines.md](./.junie/guidelines.md) for the repository rules.

## Legal

DraftForge isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

## License

MIT — see [LICENSE](./LICENSE).
