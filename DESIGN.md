# ReturnVault — Design System (`DESIGN.md`)

## Visual Direction
Archival receipt ledger meets calm personal-finance utility. Crisp porcelain canvas, deep slate ink, and a single decisive forest-emerald accent reserved for protected returnable value. Semantic urgency colors appear only where a real deadline requires attention.

## Palette Tokens
- `--bg-canvas`: `#F5F6F4` (cool gallery porcelain)
- `--bg-surface`: `#FFFFFF` (primary ledger sheet and drawers)
- `--bg-subtle`: `#ECEEEB` (segmented control track, receipt lightbox stage, subtle row hover)
- `--border-hairline`: `#E2E5E0` (1px structural dividers)
- `--border-strong`: `#C7CDC5` (inputs and interactive controls)
- `--ink-primary`: `#12191C` (primary typography, headings, dollar totals)
- `--ink-secondary`: `#47545C` (metadata, warranty dates, descriptions — WCAG AA > 7:1)
- `--ink-muted`: `#5E6B73` (secondary table labels — WCAG AA > 5.1:1)
- `--accent-primary`: `#0F766E` (forest emerald — primary CTA, active returnable balance)
- `--accent-primary-hover`: `#0D5E58`
- `--accent-tint`: `#E8F5F3`
- `--status-urgent-fg`: `#B45309` / `--status-urgent-bg`: `#FEF3C7` (4–7 days remaining)
- `--status-critical-fg`: `#BE123C` / `--status-critical-bg`: `#FFE4E6` (0–3 days remaining)
- `--status-safe-fg`: `#0F766E` / `--status-safe-bg`: `#E6F4F1` (8+ days remaining)
- `--status-closed-fg`: `#526069` / `--status-closed-bg`: `#EEF0EE` (returned, kept, or expired)

## Typography
- **Font family**: `Plus Jakarta Sans` (`next/font/google`, weights 400, 500, 600, 700). Single versatile neo-grotesk family across the entire app.
- **Numeric discipline**: `font-variant-numeric: tabular-nums` on every dollar amount, countdown, and date (no third monospace font).
- **Scale** (strict 3-size body discipline + exempt primary KPI & navbar wordmark):
  - Brand wordmark: `1.125rem` (`18px`), weight `700`, tracking `-0.025em`
  - Hero KPI figure (`$X still returnable`): `clamp(2.25rem, 4vw, 3rem)`, weight `700`, tracking `-0.035em`, line-height `1.05`
  - `--text-heading`: `1.125rem` (`18px`), weight `600`, tracking `-0.02em`
  - `--text-body`: `0.9375rem` (`15px`), weight `400`/`500`, line-height `1.45`
  - `--text-sm`: `0.8125rem` (`13px`), weight `500`, line-height `1.35` (minimum size above the fold)
- Sentence case for all labels, filters, and table headers. No uppercase tracked micro-kickers.

## Layout & Hierarchy
- Opens directly into the live Returnable Balance Ledger and Tracked Items workspace (no marketing hero banner).
- Single-line desktop top bar (`height: 64px`) with wordmark left, single primary `Add receipt` CTA + quiet utility buttons (Reminders, Settings) right.
- Grouping via whitespace and `1px` hairlines (`--border-hairline`), avoiding nested card-in-card borders.
- Filter modes use a connected segmented control, never a cluster of separate bordered buttons.

## Motion & Layout Stability (Emil Kowalski Design Engineering)
- Easing tokens:
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`
- Durations:
  - Button active press (`scale(0.97)`): `140ms var(--ease-out)`
  - Focus/hover color changes: `150ms ease` (gated with `@media (hover: hover) and (pointer: fine)`)
  - Slide-over drawers & modals: `240ms var(--ease-drawer)` enter, `190ms var(--ease-out)` exit (`transform` + `opacity` only; closed state uses `visibility: hidden` so it leaves tab order)
  - No `transition: all`, no `scale(0)`, no `ease-in`, no uniform list stagger on high-frequency filters.
- Layout stability (`CLS = 0`):
  - `scrollbar-gutter: stable` on `html` prevents page jump when drawers lock scroll.
  - Label-swapping buttons (`Copy letter` / `Copied`, `Save` / `Saved`) overlay both strings in a single CSS Grid cell (`grid-area: 1 / 1`) so width never changes.
  - Receipt thumbnails and lightbox views have explicit `width`/`height` or `aspect-ratio`.
  - Validation feedback sits in reserved containers.
  - `@media (prefers-reduced-motion: reduce)` drops positional transforms while keeping opacity fades.
