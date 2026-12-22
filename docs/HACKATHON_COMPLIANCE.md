# Hackathon compliance matrix

How to read this: each row is a requirement the project set for itself (README, `.junie/guidelines.md`, AI_SHOWCASE) or an obligation that follows from the project's own rules, the evidence in the repository, and a command that verifies it. "Verified" means a command in this repository exits 0 and asserts the point; "Documented" means the repository describes it but no command can prove it.

**Official rules:** they are not stored in this repository. A verified summary of what could be read, with source links, is in the section "Official rules: what was verified and what was not" at the end; everything the sources did not show is marked `UNVERIFIED` and must be checked by the maintainer on the official page. Nothing here claims eligibility.

Run everything in one go: `npm ci && npm run check` (typecheck, tests, guards, build, headless-Chrome smoke).

## Product requirements

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| P1 | M1 Series Board: Bo1/Bo3/Bo5, Fearless shared / per_team / off, locks visible, undo/redo, save/load replayed through the engine | `src/engine/fearless.ts`, `src/ui/views/BoardView.tsx`, `src/io/seriesFile.ts` | `npx vitest run tests/fearless.test.ts tests/fearlessValidation.test.ts tests/app.test.ts tests/ui.test.tsx` | Verified |
| P2 | The draft is exactly 20 slots (10 bans + 10 picks, 5 + 5 per side, ban1 > pick1 > ban2 > pick2); duplicates, wrong side/action/order, unknown champions or roles, Fearless violations, wrong game counts for the format, winners on incomplete drafts and games after the series is decided are rejected, also when loading a saved series | `validateDraftOrder`, `validateGameActions`, `validateSeriesState`, `createSeries` in `src/engine/fearless.ts`; `parseSavedSeries` | `npx vitest run tests/fearlessValidation.test.ts tests/app.test.ts` | Verified |
| P3 | M2 Pool Pressure: alert when a role has <= 3 viable champions | `src/engine/poolPressure.ts`, `PoolView.tsx` | `npx vitest run tests/poolPressure.test.ts tests/ui.test.tsx` | Verified |
| P4 | M3 Tendencies: every rate shows n and a 95% Wilson interval; n < 8 flagged | `src/engine/stats.ts`, `TendencyView.tsx` | `npx vitest run tests/stats.test.ts tests/ui.test.tsx` | Verified |
| P5 | M4 What-if ban: no recommendation when n < 8 ("insufficient sample"), association not causation | `src/engine/whatIf.ts`, `WhatIfView.tsx` | `npx vitest run tests/whatIf.test.ts tests/ui.test.tsx` | Verified |
| P6 | M5 Draft Edge is honest: heuristic index 0-100, "Model on synthetic data", "Not calibrated", never a win probability; comfort uses a one-to-one pick/player matching; scored against outcomes with Brier score | `src/engine/draftEdge.ts`, `src/engine/calibration.ts`, `EdgeView.tsx`, `docs/DRAFT_EDGE_METHODOLOGY.md` | `npx vitest run tests/draftEdge.test.ts tests/draftEdgeComfort.test.ts tests/calibration.test.ts`; `npm run eval:edge` | Verified. The index does **not** beat the baseline on synthetic data (Brier 0.2547 all / 0.2592 holdout vs 0.2500 for constant 0.5), and the README says so: it is an exploratory heuristic, not a calibrated probability and not a demonstrated advantage. `reliabilityBins` rejects malformed input (length mismatch, `bins` not a positive integer, predictions outside [0, 1] or non-finite, outcomes not 0/1) |
| P7 | M6 Match-Prep Report (Markdown, HTML, JSON) and DF v1 importer with line-by-line errors | `src/report/matchPrep.ts`, `src/io/dfv1.ts` | `npx vitest run tests/report.test.ts tests/dfv1.test.ts` | Verified |

## Data, IP and legal

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| D1 | 100% synthetic public data; no Riot assets, names, icons or fonts; glyphs generated in code | `src/synth/`, `scripts/ip-scan.mjs`, `scripts/guard-rules.mjs` | `npm run check:guards`; `npx vitest run tests/synth.test.ts tests/guards.test.ts` | Verified as a tripwire (file types, inline SVG, `data:image`, image `url()`, fixed deny-list of real champion / player / team names). Exemptions are listed in the README ("Guards"): `src/synth/glyph.ts` may hold SVG markup; `scripts/guard-rules.mjs`, `tests/guards.test.ts` and `tests/synth.test.ts` skip only the name check. Binary files other than media, and the text of `dist/`, are not inspected. It cannot prove originality |
| D2 | GRID data is never committed, pushed or deployed: folders, extensions, `*grid*.json|jsonl|csv` names (any depth, any case, compressed variants), forbidden fields, GRID API markers, oversized data files | `scripts/data-guard.mjs`, `.gitignore`, `.githooks/pre-commit`, CI step "check:guards" | `node scripts/data-guard.mjs`; `npx vitest run tests/guards.test.ts` (fixtures: failing and passing cases, exit codes 0/1/2) | Verified. It inspects only git-tracked or committable files (not ignored ones), and only data files by extension; the root `package.json`, `package-lock.json` and `tsconfig.json` are not inspected |
| D3 | Media (screenshots, demo video) reviewed and pinned by hash | `docs/media-manifest.json`, `scripts/media-manifest.mjs` | `node scripts/ip-scan.mjs`; `node scripts/media-manifest.mjs` | Verified: a changed or unpinned file fails. A human still has to look at new media before re-pinning |
| D4 | The official Riot legal notice is verbatim in every view and every export | `src/legal.ts`, `LegalFooter` in `src/ui/kit.tsx`, report builder | `npx vitest run tests/ui.test.tsx tests/report.test.ts tests/a11y.test.tsx`; `npm run smoke` (also checks the built bundle) | Verified |
| D5 | Imported data never leaves the browser; no backend | `src/io/`, no network code | `grep -rn "fetch(" src` returns nothing | Verified by inspection |

## Quality, accessibility, delivery

| # | Requirement | Evidence | Verify with | Status |
|---|---|---|---|---|
| Q1 | Skip link does not collide with the hash router: a button moves focus to `<main id="main" tabindex="-1">`, the route stays `#/...` | `src/App.tsx` | `npx vitest run tests/a11y.test.tsx` | Verified |
| Q2 | Title and live-region announcement on every route change; focus moves to `<main>` (with `preventScroll`) only when the navigation did not come from a pointer, so mouse/touch clicks keep their focus and scroll; no focus stealing on first load; keyboard order; browser back/forward | `src/App.tsx` | `npx vitest run tests/a11y.test.tsx` | Verified |
| Q3 | Contrast: text tokens reach AAA (7:1) on all surfaces, focus ring >= 3:1, 44 px tap targets, reduced-motion and forced-colors rules | `src/styles.css` | `npx vitest run tests/contrast.test.ts` | Verified for the design tokens. Not a substitute for a screen-reader audit (none was done) |
| Q4 | No horizontal page overflow at 390 px and 1440 px on all 7 routes; no console errors; each route has one h1 and one main | built app | `npm run build && npm run smoke` (headless Chrome) | Verified |
| Q5 | Type-check, unit/property/UI tests, guards and build pass from a clean install | `package.json`, `.github/workflows/ci.yml` | `npm ci && npm run check` | Verified locally; CI status: `gh run list -R xisco2594/draftforge` |
| Q6 | CI runs on every push and pull request (tsc, test, guards, build, smoke) | `.github/workflows/ci.yml` | `gh run list -R xisco2594/draftforge --workflow ci.yml` | Verified by the run list at submission time |
| Q7 | Demo: silent captioned walkthrough and screenshots are reproducible from versioned scripts | `scripts/smoke-demo.mjs`, `scripts/capture-demo.mjs`, `scripts/encode-demo.mjs`, `docs/demo/storyboard.json`, `src/app/demo.ts` (`?demo=` scenarios) | `node scripts/capture-demo.mjs --list`; `npx vitest run tests/demo.test.ts` | Documented and reproducible (79.0 s, 1920x1080, 25 fps, H.264, 0 audio streams). Captions are ffmpeg overlays, not app UI |
| Q8 | Repository is private; the Pages workflow is manual only, so nothing is deployed automatically | `.github/workflows/pages.yml` (`workflow_dispatch`) | `gh repo view xisco2594/draftforge --json visibility` | Verified at submission time |

## AI assistance and tools

| # | Requirement | Evidence | Status |
|---|---|---|---|
| A1 | AI use is described factually with defects found and how output is checked | `AI_SHOWCASE.md`, `docs/ai-log/` | Documented |
| A3 | Methodology write-up (Devpost Sec. 4): architecture, statistical/heuristic methods, validation and limits | `docs/METHODOLOGY_WRITEUP.md`, `docs/DRAFT_EDGE_METHODOLOGY.md` | Documented |
| A2 | JetBrains tooling used during development | `AI_SHOWCASE.md` (WebStorm 2026.3.2 installed and project opened on 2026-12-21; real WebStorm/Junie session write-up explicitly marked pending), committed `.idea/` files without machine state, `.junie/guidelines.md` | Pending real WebStorm/Junie session documentation before submission |

## Official rules: what was verified and what was not

Checked on 2026-12-22 (Europe/Madrid) by public web search. The Devpost rules page itself returned HTTP 403 to automated fetches, so its **full text was not read**: only the excerpts that a search engine returned from it, plus the JetBrains announcement, are used below. Nothing in this section was invented. Whatever those sources did not show is marked `UNVERIFIED` (pending manual verification on the official rules page).

Official sources:

- Official Rules (Devpost): https://cloud9.devpost.com/rules (hackathon page: https://cloud9.devpost.com/)
- Announcement, JetBrains Blog, 2026-11-17: https://blog.jetbrains.com/blog/2026/11/17/sky-s-the-limit-the-cloud9-jetbrains-global-hackathon-is-back/

| Topic | What the sources say | Source | Status for DraftForge |
|---|---|---|---|
| Dates | Registration and submission: 2026-11-17 11:00 PT to 2027-01-12 11:00 PT (the Devpost banner shows "Jan 12, 2027 @ 2:00pm EST", the same instant; it is 20:00 in Madrid, CET, by conversion). Judging: 2027-01-27 to 2027-02-03 (3:00 pm PT). Winners announced 2027-02-08 after 12:00 pm PT | Rules s.1 (excerpt); blog | Deadline is 2027-01-12 |
| What to build | "Build or significantly update a working project using at least one JetBrains tool" (a JetBrains IDE such as IntelliJ IDEA, PyCharm, WebStorm, Rider or DataGrip; JetBrains Air; the AI coding agent Junie), in one of three categories. The League of Legends category is "macro scouting and draft management", and its description mentions a draft organizer that tracks champion pools, picks, bans and Fearless Draft restrictions across a series | Rules s.4 (excerpt); blog | DraftForge targets this category. JetBrains use is documented (A2), not proven |
| GRID data | "GRID data is optional" | Rules s.4 (excerpt); blog | DraftForge ships and deploys none |
| Submission contents | A link to a working demo if the project is a website, otherwise a judge-accessible build in any format (for example a repository with install instructions); a demonstration video. The blog adds: a public code repository with an open-source license, a description of the approach and the JetBrains tools used, and a demo video of up to three minutes | Rules s.4 (excerpt); blog | The demo video is 79.0 s (1920x1080, 25 fps, H.264, silent; within the 3-minute limit noted in the blog). The repository is **private** today and has an MIT license: a public repository is required by the blog's summary, and making it public is a separate decision for the maintainer |
| Judging | Five equally weighted criteria: (1) Technological Implementation: how thoroughly and skillfully JetBrains tools are used, genuine effort, a working non-trivial implementation; (2) Design: a complete, coherent product experience, not just a technical proof of concept; (3) Potential Impact: a credible, specific case for solving a real problem for a real audience; (4) Quality of the Idea: creative, novel, different from existing concepts; (5) Presentation: the video shows the project working end to end and communicates the problem, the audience and why it matters | Rules s.6 (excerpt) | Not scored here. This matrix is organised by the project's own requirements, not by the judges' |
| Open-source components | Allowed if their licenses are complied with and the submission builds on and enhances them | Rules (excerpt) | Dependencies are listed in `package.json` and `package-lock.json`; no license audit of the dependency tree is included |
| Optional bonus | "Best AI-Powered Workflow Story": a short case study, post or video about how JetBrains IDEs, Air or Junie were used | Blog | `AI_SHOWCASE.md` is a candidate; not submitted |
| Prizes | USD 25,000 pool; per category winner USD 6,000 plus GDC travel, runner-up USD 2,000; bonus award USD 1,000 | Blog | Informational |

### Unverified items (not shown in public excerpts; verify on https://cloud9.devpost.com/rules)

| Item | Why it is open |
|---|---|
| Eligibility: who may enter, age, country or residency exclusions, employee/affiliate exclusions, team limits | Rules s.3 is only partly visible in the excerpts (the list of eligible entrants was cut) |
| Whether a project that existed before 2026-11-17 qualifies and what counts as a "significant update" | The excerpt says "build or significantly update" with no cut-off date visible. A third-party mirror mentions a date after 2026-11-17; it was not adopted because it is not an official source. Check the git history dates against the official text |
| Exact video requirements in the rules (maximum length, language, captions, where to host it) | The rules excerpt only says "include a demonstration video"; the 3-minute limit comes from the blog. The DraftForge video is silent with English captions |
| The exact license and repository-visibility requirement in the rules text | The blog summary says "a public code repository with an open-source license"; the rules excerpt did not show it |
| What evidence of JetBrains tool use is required, and whether one entry per category or several are allowed | Not visible |
| IP / ownership / publicity clauses, prize terms, tie-breaks, stage-one pass/fail criteria | Not visible (Stage One is mentioned but its criteria were not shown) |
| Terms attached to GRID data | Not needed while no GRID data is used; confirm before any use |
