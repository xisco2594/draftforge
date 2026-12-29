# DraftForge design spec (Hextech client style, 29 Dec 2026)

This pass restyles the existing DraftForge workspace to the League client’s Hextech language: near-black blue canvas, thin gold frames, metallic gold primary actions, Cinzel titles, and Barlow UI text. It does not introduce Riot assets, a light theme, or a second product. Data-dense panels still start with the task, keep labels visible, and show empty, loading, and error states in place.

## References reused

- Hextech tokens and recipes in the 29 Dec 2026 style brief (approximate community palette, not official Riot hex values).
- Existing DraftForge layout, density, side colours, prep path, synthetic badges, and Riot notice.
- IBM Carbon / Ant Design density for tables and forms.

## Color

| Token | Value | Use |
|---|---|---|
| `--lol-bg` | `#010a13` | Page canvas |
| `--lol-bg-2` | `#091428` | Header and vignette centre |
| `--lol-panel` | `#0a1428` | Cards and context bar |
| `--lol-panel-2` | `#0f1d33` | Inner game cards and phases |
| `--lol-raised` | `#1e2328` | Filled slots, chips, inputs |
| `--lol-gold-100` | `#f0e6d2` | Primary text and active titles |
| `--lol-gold-200` | `#c8aa6e` | Active frames and gold titles |
| `--lol-gold-300` | `#cdbe91` | Secondary text and labels |
| `--lol-gold-400` | `#c89b3c` | Primary button mid gold |
| `--lol-gold-500` | `#785a28` | Resting control borders |
| `--lol-cyan` | `#0ac8b9` | Focus and next ban/pick slot |
| `--lol-text` | `#f0e6d2` | Body text, 16.1:1 on `--lol-bg` |
| `--lol-muted` | `#cdbe91` | Secondary text, 10.8:1 on `--lol-bg` |
| `--blue-side` | `#38bdf8` | Blue side bars and dots |
| `--red-side` | `#f43f5e` | Red side bars and dots |
| `--red-side-soft` | `#fda4af` | Red side text |

Gold is reserved for frames, titles, the primary action, and the current prep step. Cyan is reserved for focus and the next slot. Side colours stay blue and red. Status never relies on colour alone: locks say `LOCKED`, errors say `Import rejected`, empty filters say `No champions match`.

## Typography

Hosted OFL files live in `public/fonts/` with `OFL-Barlow.txt` and `OFL-Cinzel.txt`.

- Display: `Cinzel`, uppercase via CSS, 13 px or larger. Brand 24/700, panel titles 18/600, game titles 15/600, nav 13/600.
- UI: `Barlow` 400/500/600/700. Body 15/1.45. Labels 12/600 uppercase. Tables 14; headers 12/600 uppercase.
- Numbers: Barlow with `tabular-nums`.
- Cinzel is never used for tables or paragraphs.

## Spacing, radius, shadow

- Scale: `4, 8, 12, 16, 24, 32` px
- Controls and panels: `2px` radius; primary buttons use a 6 px cut corner
- Main panels: 1 px gold gradient frame and `--shadow-panel`
- Focus: 2 px `#0ac8b9`, offset 2 px
- Tap targets: `--tap: 44px` on general controls; compact board buttons stay at least `32px`

## Layout at 1920×1080

- App width: `min(1840px, 100%)` with `20px` side padding.
- Header, synthetic-data context bar, and Riot footer stay on every view, including Series Board.
- Two synthetic indicators: the short `synthetic` badge in Series setup and the context-bar badge `synthetic data`.
- Series Board: setup drawer, split board/pool, pinned next-action bar. Game 1, Game 2 Fearless locks, the Fearless note, the next action, and the Riot notice stay on screen.
- Prep path: eight numbered steps. The current step is marked with the word `Current` as well as the gold fill.
- Draft-order chips stay two per phase row so `BAN` / `PICK` labels are fully visible.
- Ban/pick slots are square. The next empty slot uses a cyan frame.

## Components

- **Primary button:** metallic gold gradient, `#010a13` label, uppercase via CSS. The visible text is unchanged.
- **Secondary button:** dark fill, 1 px gold border.
- **Active nav tab:** cream text, gold underline, no solid amber fill.
- **Context bar:** `synthetic data` badge plus series, Fearless mode, game, teams, and score.
- **Empty / error / loading:** same recovery actions and copy as before.

## Out of scope

No new routes, no data-model changes, no logo swap, no light theme, no renamed labels.
