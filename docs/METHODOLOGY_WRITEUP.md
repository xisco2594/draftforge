# DraftForge — Methodology Write-up (Devpost Sec. 4)

DraftForge is a 100% client-side, deterministic Fearless Draft series planner and match-prep analyzer built for League of Legends coaching workflows (Bo1, Bo3, and Bo5). Every number displayed in the UI carries its sample size (`n`), confidence bounds where applicable, and an explicit methodological boundary.

## 1. System Architecture

DraftForge runs entirely in the browser with no backend, no external API calls, and no telemetry (`src/io/` keeps imported datasets strictly local to the browser session).

- **Stack:** React 19, strict TypeScript (`tsconfig.json`), Vite 6 (`base: './'` for static hosting), Zod v4 schema validation, and zero runtime UI framework dependencies.
- **Pure Domain Engines (`src/engine/`):**
  - `fearless.ts`: enforces the 20-slot draft contract (`ban1 -> pick1 -> ban2 -> pick2`, 10 bans + 10 picks, 5 per side), Bo1/Bo3/Bo5 series rules, Fearless lock modes (`shared`, `per_team`, `off`), undo/redo history, and full replay validation on saved JSON series (`src/io/seriesFile.ts`).
  - `poolPressure.ts`: tracks viable champions remaining per player/role after Fearless locks and raises a role alert when `<= 3` viable champions remain.
  - `stats.ts`: computes rates with 95% Wilson score confidence intervals across edge cases (`n = 0`, `k = 0`, `k = n`) and flags low samples (`n < 8`).
  - `whatIf.ts`: combines deterministic Fearless pool trajectories with historical Game 1–Game 2 pivot associations when a target champion is banned in Game 1. Recommendations are hard-blocked whenever `n < 8` ("insufficient sample") and explicitly framed as association, not causation.
  - `draftEdge.ts` & `calibration.ts`: computes an exploratory 0–100 heuristic index (`DraftEdgeResult.calibrated` is the literal type `false`) and scores it against outcomes via Brier score, log loss, and reliability bins.
- **Data & Reporting Layers (`src/synth/`, `src/io/`, `src/report/`):**
  - `src/synth/`: deterministic seeded synthetic pack (`seed: 20261221`, 120 series, 433 games) with 100% fictional teams, players, and champions plus programmatic SVG monogram glyphs (`src/synth/glyph.ts`).
  - `src/io/dfv1.ts` & `src/io/csv.ts`: DF v1 CSV/JSON importer with line-by-line schema validation and error reporting.
  - `src/report/matchPrep.ts`: exports match-prep reports in Markdown, HTML, and JSON, embedding the verbatim Riot legal notice (`src/legal.ts`) in every view and export.

## 2. Analytical & Heuristic Models

### 2.1 Statistical Rigor (Tendencies & What-If Ban)
- **Wilson Score Intervals:** All empirical rates report `n` alongside a 95% Wilson confidence interval (`src/engine/stats.ts`) rather than bare point estimates.
- **Sample-Size Guardrail:** Samples with `n < 8` are flagged in Tendencies and hard-blocked from producing a prescriptive recommendation in What-If Ban (`src/engine/whatIf.ts`).

### 2.2 Draft Edge Heuristic Index (Explicitly Uncalibrated)
Full derivation and evaluation live in [`docs/DRAFT_EDGE_METHODOLOGY.md`](./DRAFT_EDGE_METHODOLOGY.md). For the active game, Draft Edge combines six blue-minus-red differences with fixed, hand-chosen weights passed through `sigmoid(logit) * 100`:

| Factor | Definition (blue - red) | Hand-set weight |
|---|---|---:|
| Player comfort | Optimal 1-to-1 pick-to-player assignment (`computeTeamComfort`, exhaustive search over <= 5 picks; role-constrained; unknown comfort prior `0.35`, no artificial floor on recorded low comfort) | 1.4 |
| Opponent tendency | Mean historical pick rate of each side's picks (0 without scouting report) | 1.2 |
| Archetype synergy | Largest archetype-tag overlap divided by pick count | 0.8 |
| Pool pressure | Mean Fearless pool burn ratio (red minus blue) | 0.7 |
| Patch meta tier | Mean `(tier - 1) / 4` of picked champions on the series patch (unknown = tier 3) | 0.6 |
| Side offset | Constant offset | 0.05 |

**Measured calibration check (`npm run eval:edge` on the 433-game synthetic pack, seed `20261221`):**
- All 433 games: Brier score **0.2547** (log loss **0.7029**) vs constant `0.5` baseline **0.2500** (`0.6931`).
- Series-level holdout (107 games, series index mod 4 = 3): Brier score **0.2592** (log loss **0.7121**) vs **0.2500**.
- Because synthetic winners are drawn independently of draft quality (aside from the planted what-if effect), the index does not beat the `0.5` baseline. DraftForge therefore presents Draft Edge strictly as a transparent, uncalibrated decomposition of draft factors—never as a win probability.

## 3. Data Hygiene, IP & Security Controls

- **Zero GRID Data & Zero Third-Party IP:** DraftForge ships no GRID data and no Riot art, icons, fonts, or real pro/champion names. Two automated guards run in CI and locally (`npm run check:guards`):
  - `scripts/ip-scan.mjs`: verifies no unpinned media (`docs/media-manifest.json`), no static SVGs, no inline SVG outside `src/synth/glyph.ts`, no `data:image` URIs, and no restricted real names.
  - `scripts/data-guard.mjs`: blocks GRID folders, extensions, `*grid*.json|jsonl|csv` filenames, forbidden fields, and oversized data files.
- **Secret Hygiene:** Full git history is scanned with `gitleaks` (`0` findings).

## 4. Automated Validation & Quality Gates

The single verification command `npm ci && npm run check` executes five deterministic stages:
1. `tsc --noEmit` — strict TypeScript typecheck across `src/` and `tests/`.
2. `vitest run` — unit, property (`fast-check`), accessibility, contrast, and guard-fixture tests across 22 test suites (`tests/`).
3. `npm run check:guards` — IP scan (`scripts/ip-scan.mjs`) and GRID data guard (`scripts/data-guard.mjs`).
4. `vite build` — clean production bundle.
5. `npm run smoke` — headless Chrome smoke test (`scripts/smoke-demo.mjs`) verifying all 7 routes and 4 demo scenarios load with zero console errors, one `<h1>` and `<main>` per route, verbatim legal notice, and zero horizontal overflow at `390 px` (mobile) and `1440 px` (desktop).

## 5. Known Limitations

- **Synthetic Pack Only:** Default data is synthetic; real predictive calibration would require labelled match outcomes split by series (never by game), out-of-sample weight fitting or Platt/isotonic calibration, and reliability diagrams for a defined patch/region population.
- **Imported Comfort Proxy:** For user-imported DF v1 datasets, player comfort is approximated from pick frequency rather than direct player ratings.
- **Accessibility Scope:** Design-token contrast and keyboard/focus behavior are verified by automated tests (`tests/contrast.test.ts`, `tests/a11y.test.tsx`), but no manual screen-reader audit has been performed.
- **Demo Video Overlays:** `docs/demo/draftforge-demo.mp4` (`79.0 s`, `1920x1080`, `25 fps`, H.264, silent) is generated deterministically from viewport captures (`scripts/capture-demo.mjs`, `scripts/encode-demo.mjs`); captions are ffmpeg overlays, not in-app UI.

## 6. Reproducibility

```bash
npm ci
npm run check                                   # typecheck + tests + guards + build + headless-Chrome smoke
npm run eval:edge                               # Brier score & log loss evaluation on synthetic pack
node scripts/capture-demo.mjs --list            # list deterministic demo scenarios
```
