# DraftForge design spec (judge-facing polish, 29 Dec 2026)

This pass keeps the existing DraftForge dark workspace. It does not introduce a new brand, a light theme, or a second visual system. Data-dense panels follow the same density rules as IBM Carbon / Ant Design: start with the task, keep labels visible, and show empty, loading, and error states in place.

## References reused

- Existing product tokens in `DESIGN.md` and `src/styles.css` (OKLCH dark surfaces, amber accent, cyan/crimson sides).
- IBM Carbon data-table density: 14–16 px body, tabular numbers, visible column headers, no decorative metric cards.
- Ant Design form layout: labels above fields, one primary action per panel, error text next to the failed action.

## Color

| Token | Value | Use |
|---|---|---|
| `--bg` | `oklch(0.16 0.01 260)` | Page canvas |
| `--panel` | `oklch(0.20 0.01 260)` | Cards, context bar, nav rest |
| `--elevated` | `oklch(0.24 0.012 260)` | Inputs, chips, next-action dock |
| `--text` | `oklch(0.96 0 0)` | Primary text |
| `--muted` | `oklch(0.70 0.01 260)` | Secondary text |
| `--accent` | `oklch(0.78 0.16 75)` | Active nav, primary CTA, next draft slot only |
| `--blue-side` | `#38bdf8` | Blue side |
| `--red-side` | `#f43f5e` | Red side |
| `--ok` / `--warn` / `--err` | `oklch(0.72 0.15 150)` / `oklch(0.78 0.15 80)` / `oklch(0.62 0.20 25)` | Success, warning, error |
| Hex anchors kept for contrast tests | `--graphite-900 #0e1116`, `--text #f2f5f9`, `--muted #a9b4c4`, `--amber #f5a524`, `--focus #7ee8f5` | WCAG checks in `tests/contrast.test.ts` |

Amber is reserved for the current step and the primary action. Status never relies on color alone: locks say `LOCKED`, errors say `Import rejected`, empty filters say `No champions match`.

## Typography

- UI family: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
- Metrics: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` with `tabular-nums`
- Body at 1920×1080: `15px / 1.45`
- Brand title: `22px / 700`
- Brand tagline: `14px / 1.3`, one line at 1920
- Card titles: `18px / 700`
- Section labels (`BAN 1`, `PICK 1`): `13px / 700`, letter-spacing `0.08em`
- Table body: `14px`; table headers: `12px / 600`, uppercase, letter-spacing `0.05em`
- Secondary / legal: `13px / 1.5`

## Spacing, radius, shadow

- Scale: `4, 8, 12, 16, 24, 32` px
- Control radius: `6px`
- Panel radius: `10px`
- Cards: 1 px border `oklch(1 0 0 / 0.08)`, no drop shadow on the board workspace
- Next-action dock: `0 4px 16px oklch(0 0 0 / 0.25)`
- Focus: `3px` solid `#7ee8f5`, offset `2px`
- Tap targets: `--tap: 44px` on general controls; compact board buttons stay at least `32px`

## Layout at 1920×1080

- App width: `min(1840px, 100%)` with `20px` side padding, so the board and tables use the judge viewport.
- Header, synthetic-data context bar, and Riot footer stay on every view, including Series Board.
- One synthetic indicator: the context-bar badge `synthetic data`. Series setup does not repeat it.
- One create-series path: open Series setup and press `Start new series`. The prep path only points at that step.
- Series Board: setup drawer, split board/pool, pinned next-action bar. The workspace fills the remaining viewport so Game 1, Game 2 Fearless locks, and the next action stay on screen. Completed games use a denser slot size so the current game stays readable.
- Prep path under the header: eight numbered steps that match the demo flow. The current step is marked with text (`Current`) as well as the amber fill.

## Components

- **Primary button:** amber fill, `#111` label, 6 px radius.
- **Secondary button:** elevated fill, 1 px border.
- **Context bar:** `synthetic data` badge plus series, Fearless mode, game, teams, and score.
- **Empty state:** short heading, one sentence, and the control that recovers (clear search, pick a champion, paste valid DF v1).
- **Error state:** red border, `role="alert"`, problem count, and “Nothing was changed.”
- **Loading:** existing boot skeleton in `#root` until React mounts; failed boot keeps the reload action.

## Out of scope

No new routes, no data-model changes, no logo swap, no light theme.
