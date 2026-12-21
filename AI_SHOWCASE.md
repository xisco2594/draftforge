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
| `scripts/ip-scan.mjs` | No raster images outside `docs/screens/`, no static SVGs, no inline SVG outside the glyph generator, no `data:image` |
| `scripts/data-guard.mjs` | No tracked file under GRID data paths or with GRID data extensions |
| Headless Chrome smoke run | The built app loads all seven routes without console errors and shows the legal notice (run during Block 2 review; the script is not part of the repository) |
| `npm run build` | Production bundle builds with `base: './'` |

## What the log does and does not cover
- The AI log records only the defects caught in Block 1. It does not claim that no other defects existed or that every file was model-generated.
- Test counts and exit codes are those printed by the commands above at the time of each commit; they are not a statement about correctness beyond what the tests assert.
- The synthetic data and the Draft Edge model are illustrative. They do not predict real matches.

## Demo recording
`docs/demo/draftforge-demo.mp4` is a silent 1920x1080 screen recording of the built app on the synthetic pack, produced with a scripted headless Chrome session (Playwright) and encoded with ffmpeg. The capture script is not kept in the repository. The on-screen captions in the video are overlays injected by that script; they are not part of the app.
