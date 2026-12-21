# DraftForge

**DraftForge** turns a Best-of-3 / Best-of-5 **Fearless Draft** series into one evidence-backed plan: it tracks which champions each team has burned across games, measures remaining comfort pool pressure per role, surfaces opponent tendencies with sample sizes (`n`) and 95% Wilson confidence intervals, and simulates *"What if I ban X in Game 1?"* scenarios.

## Synthetic-First & GRID Data Guard

- **100% Synthetic Public Mode:** All 60 champions, 8 teams, 40 players, and geometric SVG glyphs in this repository are completely fictional and deterministically generated from a fixed PRNG seed. Zero Riot Games / League of Legends assets, icons, or names are included.
- **Strict GRID Data Guard:** Proprietary GRID esports datasets must **never** be committed to git or deployed publicly. `.gitignore` explicitly blocks `data/grid/`, `grid-data/`, `.local-data/`, `*grid*.json`, `*grid*.jsonl`, `*.zst`, `*.jsonl`, `*.parquet`, `*.sqlite`, and `*.duckdb`.

## Architecture

### Block 1: pure engine + synthetic generator

- `src/engine/fearless.ts` — Pure Fearless Draft Bo1/Bo3/Bo5 state machine (`shared` hard Fearless, `per_team` soft Fearless, `off`), configurable 20-step draft order, strict action validation, undo/redo.
- `src/engine/stats.ts` — 95% Wilson score intervals, small-sample flag (`n < 8`), opponent pick/ban tendencies, G1 vs G3+ shifts.
- `src/engine/poolPressure.ts` — Per-role comfort pool depletion with `healthy` / `warning` / `critical` alerts (alert at <= 3 viable).
- `src/engine/whatIf.ts` — "What if we ban X in G1?": deterministic pool trajectory + conditional history. With `n < 8` it returns `"insufficient sample"` and **no recommendation**.
- `src/engine/draftEdge.ts` — Transparent logistic model; returns every contribution (player comfort, opponent tendency, archetype synergy, pool pressure, plus meta tier and a side offset), never a black box.
- `src/synth/` — Deterministic PRNG, 60 fictional champions, 8 fictional teams, planted signals, generated geometric SVG glyphs, Fearless-compliant series simulator.

### Block 2: SPA (hash-routed, no backend)

| View (`#/route`) | Requirement | What it does |
|---|---|---|
| `#/board` | M1 | Bo1/Bo3/Bo5, Fearless shared/per_team/off, Blue vs Red, bans/picks per game, visible Fearless locks, Undo/Redo (Ctrl+Z / Ctrl+Y), Save/Load series JSON (replayed through the engine on load) |
| `#/pool` | M2 | Viable champions left per team and role, pressure bars, alert when <= 3 viable |
| `#/tendencies` | M3 | Rival tendencies by patch/side/phase/role with n, 95% Wilson interval and an evidence drawer of supporting synthetic series |
| `#/whatif` | M4 | What-if ban simulator; blocks the recommendation and shows "insufficient sample" when n < 8 |
| `#/edge` | M5 | Draft Edge with contribution bars and the fixed label "Model on synthetic data" |
| `#/report` | M6 | Match-Prep Report: Markdown, printable HTML and JSON (download + preview) |
| `#/data` | M6 | DF v1 importer (JSON/CSV, strict zod validation with line-by-line errors) and a way back to the synthetic dataset |

`src/app/` holds the pure reducer/selectors, `src/io/` the DF v1 and series-file schemas (zod), `src/report/` the report builder, `src/ui/` the React views. The official Riot legal notice is rendered by the app shell in every view and in every export.

### DF v1 format

CSV header: `series_id,game_no,patch,blue_team,red_team,winner_side,order,side,action,champion,role` (one row per draft action). JSON: `{ "schema": "draftforge/v1", "fearless_mode": "shared", "champions": [...optional], "rows": [...] }` or a bare array of rows. Duplicate rows, order out of 1..20, repeated champions in a game, inconsistent game headers, missing games and Fearless violations are reported per line/row. Pools are derived from pick frequency per team and role. Use "Download sample" in the Data view for a valid example.

### Guards (anti-copyright, GRID data)

- `npm run check:guards` = `scripts/ip-scan.mjs` (no raster images outside `docs/screens/`, no static SVGs, no inline SVG outside the glyph generator, no `data:image`) + `scripts/data-guard.mjs` (nothing under `data/grid/`, `.local-data/` or with GRID extensions is tracked or committable).
- `.githooks/pre-commit` runs both (enable with `git config core.hooksPath .githooks`).
- `vite.config.ts` uses `base: './'` so the build works from a GitHub Pages sub-path.

## Development & Verification

```bash
npm install
npx tsc --noEmit
npm test
npm run check:guards
npm run build
```

Verify the GRID `.gitignore` guard:

```bash
git check-ignore -v data/grid/sample.json
```

## Legal

DraftForge isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

## License

MIT — see [LICENSE](./LICENSE).
