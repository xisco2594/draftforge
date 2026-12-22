# AI showcase

Factual notes on how AI assistance was used in this repository and how its output is checked. Nothing here claims more than the logs support.

## Setup
- Local model: `qwen4-35b-a3b-ud-q5_k_xl`, served by a local Strata 0.2.36 instance through an OpenAI-compatible endpoint on the developer's own PC. No cloud model was needed for the Block 1 generation described in [`docs/ai-log/2026-12-21.md`](./docs/ai-log/2026-12-21.md).
- IDE: WebStorm 2026.3.2 was installed on 2026-12-21 and the project was opened in it. WebStorm created the `.idea/` project folder (module, VCS mapping and Node runtime settings). Only the files without machine-specific content are committed: `.idea/.gitignore`, `.idea/draftforge.iml`, `.idea/modules.xml` and `.idea/vcs.xml`. `.idea/workspace.xml` and `.idea/usage.statistics.xml` are git-ignored because they hold local, per-user state.
- Repository rules for AI agents live in [`.junie/guidelines.md`](./.junie/guidelines.md).

## Real defects found in the local model's output (Block 1, 2026-12-21)
From [`docs/ai-log/2026-12-21.md`](./docs/ai-log/2026-12-21.md); all were fixed in the repository:

1. **Role naming.** The model emitted `adc` where the engine's `Role` type uses `bot`. The roster seed and glyph code were corrected to `bot`.
2. **Truncation.** A generation call with a low `max_tokens` returned cut-off output. It was rejected and re-run with a higher limit.
3. **XML escaping.** `glyph.ts` put the champion name into the SVG `aria-label` without escaping. `escapeXml` now escapes `&`, `<`, `>` and quotes.
4. **Compound monograms.** Names with several words produced wrong monograms. `getChampionMonogram` now splits on non-alphanumeric characters and uses the initials of the first two words.

## Where the AI is not trusted
The model proposes; deterministic checks decide.

| Check | What it verifies |
|---|---|
| `npx tsc --noEmit` | Strict TypeScript across `src` and `tests` |
| Vitest + fast-check (`npm test`) | Engine rules (Fearless locks, draft order, undo/redo), Wilson intervals including n=0, k=0 and k=n, the n < 8 what-if block, pool pressure, Draft Edge contributions, synthetic generator determinism, DF v1 importer, report exports, guards |
| `scripts/ip-scan.mjs` | No raster images outside `docs/screens/`, no static SVGs, no inline SVG outside the glyph generator, no `data:image`, no real champion / player / team names, no `*grid*` data files, media pinned by hash |
| `scripts/data-guard.mjs` | No tracked file under GRID data paths, with GRID data extensions or `*grid*.json|jsonl|csv` names, and no forbidden fields or real names inside data files |
| `npm run smoke` (`scripts/smoke-demo.mjs`, headless Chrome) | The built app loads all seven routes and four demo scenarios without console errors, shows the legal notice, has one h1 and one main per route, and has no horizontal overflow at 390 px and 1440 px. The script is versioned in the repository |
| `npm run eval:edge` | Brier score of the Draft Edge index on the synthetic pack (no skill; documented in `docs/DRAFT_EDGE_METHODOLOGY.md`) |
| `npm run build` | Production bundle builds with `base: './'` |

## Defects found and fixed in the review pass (2026-12-21, from three independent audits)
Three model audits (a cloud model and two local models) scored the repository 7.1 to 7.6 out of 10 and agreed on these points. All were reproduced or confirmed in the code and fixed, each with a test:

1. **Comfort bug.** `averageComfort` took the maximum comfort of each champion over all five players, so one player could "play" every pick, roles were ignored and a floor of 0.35 hid low comfort. Replaced by a one-to-one matching (`computeTeamComfort`).
2. **Overclaiming statistics.** Draft Edge presented a hand-weighted logistic as a win probability. It is now a labelled heuristic index and is scored with the Brier score (it shows no skill on synthetic data, and the documentation says so).
3. **Skip link.** `href="#main"` collided with the hash router. It is now a button that moves focus; route changes move focus, update the title and announce the view.
4. **Guards weaker than documented.** `*grid*.json|csv` patterns, restricted names, oversized data, >2 MB files and unpinned media were not checked. They are now, with fixture tests.
5. **Draft order.** `validateDraftOrder` only checked numbering. It now enforces the 20-slot contract, and whole games and series are validated, including saved files.
6. **Found while testing, not in the audits:** redo after undoing a completed game left `currentGameIndex` on the finished game. Fixed and covered by a regression test.

## What the log does and does not cover
- The AI log records only the defects caught in Block 1. It does not claim that no other defects existed or that every file was model-generated.
- Test counts and exit codes are those printed by the commands above at the time of each commit; they are not a statement about correctness beyond what the tests assert.
- The synthetic data and the Draft Edge model are illustrative. They do not predict real matches.

## Demo recording
`docs/demo/draftforge-demo.mp4` is a silent 1920x1080 walkthrough (79.0 s, 25 fps, H.264, 0 audio streams) of the built app on the synthetic pack. Its frames are viewport captures taken by `scripts/capture-demo.mjs --frames` from the `?demo=` scenarios listed in `docs/demo/storyboard.json`, and it is encoded by `scripts/encode-demo.mjs` with ffmpeg. The captions are drawn by ffmpeg over the frames; they are not part of the app. The previous video (recorded with an earlier UI and an unversioned script) was replaced because it predated the heuristic-index labelling.

## WebStorm & Junie workflow (Devpost submission note)
- [PENDIENTE — documentar uso real de WebStorm / Junie antes de enviar a Devpost]
- Current factual baseline in this repository: WebStorm 2026.3.2 was installed and opened on this repository on 2026-12-21 (creating the clean `.idea/` project files), and `.junie/guidelines.md` defines the agent rules. Concrete WebStorm/Junie development sessions, prompts, and screenshots must be recorded here once executed, without fabricating prior usage.
