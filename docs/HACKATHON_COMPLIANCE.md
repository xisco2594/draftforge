# Hackathon compliance matrix

How to read this: each row is a requirement the project set for itself (README, `.junie/guidelines.md`, AI_SHOWCASE) or an obligation that follows from the project's own rules, the evidence in the repository, and a command that verifies it. "Verified" means a command in this repository exits 0 and asserts the point; "Documented" means the repository describes it but no command can prove it.

**Not in this repository:** the official hackathon rules, scoring criteria and submission form. Rows that depend on them are listed at the end as *Unverified* and must be checked by the maintainer against the official text. Nothing here claims eligibility.

Run everything in one go: `npm ci && npm run check` (typecheck, tests, guards, build, headless-Chrome smoke).

## Product requirements

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| P1 | M1 Series Board: Bo1/Bo3/Bo5, Fearless shared / per_team / off, locks visible, undo/redo, save/load replayed through the engine | `src/engine/fearless.ts`, `src/ui/views/BoardView.tsx`, `src/io/seriesFile.ts` | `npx vitest run tests/fearless.test.ts tests/fearlessValidation.test.ts tests/app.test.ts tests/ui.test.tsx` | Verified |
| P2 | The draft is exactly 20 slots (10 bans + 10 picks, 5 + 5 per side, ban1 > pick1 > ban2 > pick2); duplicates, wrong side/action/order, unknown champions or roles, Fearless violations, wrong game counts for the format, winners on incomplete drafts and games after the series is decided are rejected, also when loading a saved series | `validateDraftOrder`, `validateGameActions`, `validateSeriesState`, `createSeries` in `src/engine/fearless.ts`; `parseSavedSeries` | `npx vitest run tests/fearlessValidation.test.ts tests/app.test.ts` | Verified |
| P3 | M2 Pool Pressure: alert when a role has <= 3 viable champions | `src/engine/poolPressure.ts`, `PoolView.tsx` | `npx vitest run tests/poolPressure.test.ts tests/ui.test.tsx` | Verified |
| P4 | M3 Tendencies: every rate shows n and a 95% Wilson interval; n < 8 flagged | `src/engine/stats.ts`, `TendencyView.tsx` | `npx vitest run tests/stats.test.ts tests/ui.test.tsx` | Verified |
| P5 | M4 What-if ban: no recommendation when n < 8 ("insufficient sample"), association not causation | `src/engine/whatIf.ts`, `WhatIfView.tsx` | `npx vitest run tests/whatIf.test.ts tests/ui.test.tsx` | Verified |
| P6 | M5 Draft Edge is honest: heuristic index 0-100, "Model on synthetic data", "Not calibrated", never a win probability; comfort uses a one-to-one pick/player matching; scored against outcomes with Brier score | `src/engine/draftEdge.ts`, `src/engine/calibration.ts`, `EdgeView.tsx`, `docs/DRAFT_EDGE_METHODOLOGY.md` | `npx vitest run tests/draftEdge.test.ts tests/draftEdgeComfort.test.ts tests/calibration.test.ts`; `npm run eval:edge` | Verified (the index shows no skill on synthetic data: Brier 0.2547 vs 0.2500, documented) |
| P7 | M6 Match-Prep Report (Markdown, HTML, JSON) and DF v1 importer with line-by-line errors | `src/report/matchPrep.ts`, `src/io/dfv1.ts` | `npx vitest run tests/report.test.ts tests/dfv1.test.ts` | Verified |

## Data, IP and legal

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| D1 | 100% synthetic public data; no Riot assets, names, icons or fonts; glyphs generated in code | `src/synth/`, `scripts/ip-scan.mjs`, `scripts/guard-rules.mjs` | `npm run check:guards`; `npx vitest run tests/synth.test.ts tests/guards.test.ts` | Verified as a tripwire (file types, inline SVG, deny-list of real champion / player / team names). It cannot prove originality |
| D2 | GRID data is never committed, pushed or deployed: folders, extensions, `*grid*.json|jsonl|csv` names (any depth, any case, compressed variants), forbidden fields, GRID API markers, oversized data files | `scripts/data-guard.mjs`, `.gitignore`, `.githooks/pre-commit`, CI step "check:guards" | `node scripts/data-guard.mjs`; `npx vitest run tests/guards.test.ts` (fixtures: failing and passing cases, exit codes 0/1/2) | Verified |
| D3 | Media (screenshots, demo video) reviewed and pinned by hash | `docs/media-manifest.json`, `scripts/media-manifest.mjs` | `node scripts/ip-scan.mjs`; `node scripts/media-manifest.mjs` | Verified: a changed or unpinned file fails. A human still has to look at new media before re-pinning |
| D4 | The official Riot legal notice is verbatim in every view and every export | `src/legal.ts`, `LegalFooter` in `src/ui/kit.tsx`, report builder | `npx vitest run tests/ui.test.tsx tests/report.test.ts tests/a11y.test.tsx`; `npm run smoke` (also checks the built bundle) | Verified |
| D5 | Imported data never leaves the browser; no backend | `src/io/`, no network code | `grep -rn "fetch(" src` returns nothing | Verified by inspection |

## Quality, accessibility, delivery

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| Q1 | Skip link does not collide with the hash router: a button moves focus to `<main id="main" tabindex="-1">`, the route stays `#/...` | `src/App.tsx` | `npx vitest run tests/a11y.test.tsx` | Verified |
| Q2 | Focus, title and live-region announcement on every route change; no focus stealing on first load; keyboard order; browser back/forward | `src/App.tsx` | `npx vitest run tests/a11y.test.tsx` | Verified |
| Q3 | Contrast: text tokens reach AAA (7:1) on all surfaces, focus ring >= 3:1, 44 px tap targets, reduced-motion and forced-colors rules | `src/styles.css` | `npx vitest run tests/contrast.test.ts` | Verified for the design tokens. Not a substitute for a screen-reader audit (none was done) |
| Q4 | No horizontal page overflow at 390 px and 1440 px on all 7 routes; no console errors; each route has one h1 and one main | built app | `npm run build && npm run smoke` (headless Chrome) | Verified |
| Q5 | Type-check, unit/property/UI tests, guards and build pass from a clean install | `package.json`, `.github/workflows/ci.yml` | `npm ci && npm run check` | Verified locally; CI status: `gh run list -R xisco2594/draftforge` |
| Q6 | CI runs on every push and pull request (tsc, test, guards, build, smoke) | `.github/workflows/ci.yml` | `gh run list -R xisco2594/draftforge --workflow ci.yml` | Verified by the run list at submission time |
| Q7 | Demo: silent captioned walkthrough and screenshots are reproducible from versioned scripts | `scripts/smoke-demo.mjs`, `scripts/capture-demo.mjs`, `scripts/encode-demo.mjs`, `docs/demo/storyboard.json`, `src/app/demo.ts` (`?demo=` scenarios) | `node scripts/capture-demo.mjs --list`; `npx vitest run tests/demo.test.ts` | Documented and reproducible. The MP4 itself is binary: the captions are ffmpeg overlays, not app UI |
| Q8 | Repository is private; the Pages workflow is manual only, so nothing is deployed automatically | `.github/workflows/pages.yml` (`workflow_dispatch`) | `gh repo view xisco2594/draftforge --json visibility` | Verified at submission time |

## AI assistance and tools

| # | Requirement | Evidence | Status |
|---|---|---|---|
| A1 | AI use is described factually with defects found and how output is checked | `AI_SHOWCASE.md`, `docs/ai-log/` | Documented |
| A2 | JetBrains tooling used during development | `AI_SHOWCASE.md` (WebStorm 2026.3.2 installed and the project opened on 2026-12-21), committed `.idea/` files without machine state, `.junie/guidelines.md` | Documented only. No IDE log is included, so this cannot be verified from the repository |

## Unverified: depends on the official rules (maintainer to confirm)

| Item | Why it is open |
|---|---|
| Eligibility and category | The official rules are not in the repository |
| Required JetBrains usage and how to prove it | A2 is documented, not proven; check what evidence the rules ask for |
| Allowed use of GRID data and any terms attached to it | DraftForge ships and deploys none; confirm that this is what the rules require |
| Demo length, language, captions or narration requirements | The video is about 80 seconds, silent, English captions; check against the limit |
| Submission mechanics (public URL or repository, license, form fields) | This repository is private and Pages is manual; making anything public is a separate decision for the maintainer |
| Scoring criteria | Unknown; the matrix above is organised by the project's own requirements, not by the judges' |
