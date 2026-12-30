# DraftForge — DESIGN.md

Dark-mode OKLCH design system and layout specification for DraftForge. Concrete judge-facing values for the 29 Dec 2026 polish pass are in [docs/design-spec.md](docs/design-spec.md).

## Surface & Text Tokens (OKLCH Dark Mode)
- `--bg: oklch(0.16 0.01 260)` (canvas)
- `--panel: oklch(0.20 0.01 260)` (cards, panes)
- `--elevated: oklch(0.24 0.012 260)` (controls, chips, next-action dock)
- `--border: oklch(1 0 0 / 0.08)`
- `--text: oklch(0.96 0 0)` · `--muted: oklch(0.70 0.01 260)`

## Strict Color Roles
- `--accent: oklch(0.78 0.16 75)` (amber/gold): active nav tab, primary CTA, active draft step ONLY.
- `--blue-side: oklch(0.78 0.13 210)` (cyan/blue): Blue side slots, chips, bars, buttons.
- `--red-side: oklch(0.65 0.22 15)` (`#f43f5e` crimson/coral): Red side slots, chips, bars, buttons (never amber).
- Semantic: `--ok: oklch(0.72 0.15 150)` · `--warn: oklch(0.78 0.15 80)` · `--err: oklch(0.62 0.20 25)`.
- Role accents (2px subtle card top border + filter pill dot):
  - Top `#60a5fa` · Jungle `#34d399` · Mid `#c084fc` · Bot `#fb7185` · Support `#38bdf8`.

## Typography & Geometry
- UI: system sans / Inter (`14px/20px`), `font-semibold` (600) titles, max 3 sizes per screen.
- Metrics & steps: monospace with `font-variant-numeric: tabular-nums`.
- Radii: `6px` controls, `10px` panels. Spacing on 4px scale (`4/8/12/16/24/32`).
- Motion: `150ms cubic-bezier(0.16, 1, 0.3, 1)` on opacity/transform; honors `prefers-reduced-motion`.

## Layout (First 5 Seconds)
- `Series setup` collapsed in a compact top drawer so `Series Board` + `Champion Pool` sit above the fold at `1440x900`.
- Desktop (`>=1024px`): 2-column split-pane with independent scroll + pinned bottom `Next action` bar (0 overlap).
- Mobile (`390x844`): single-column flow, touch targets `>=36px`, 0 `sticky/fixed` collisions.
