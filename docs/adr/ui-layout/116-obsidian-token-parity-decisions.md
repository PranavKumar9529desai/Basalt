# ADR-116: Obsidian token-parity decisions

**Status:** accepted · **Date:** 2026-11-20
**Relates to:** ADR-093 (token indirection), ADR-095 (type scale), ADR-096 (token contract layers)

## Context

Obsidian 1.14.4 (`app-1.14.4.css`, sha256 `866e50ac84dd…`) was measured against
Basalt's token graph. The measurement lived in a now-deleted `parity/` folder: a
hand-maintained 51-row token map, generated reports, live computed-style
snapshots, and one-off tools. This ADR keeps the **decisions**; the generated
data was dropped because it is reproducible from the pinned external bundle.

**We do not aim for parity.** Every visible difference is either fixed or
recorded as chosen. Two surfaces are deliberately better — callouts and tables —
and are marked `keep-ours` so no tool queues them as work.

The broader architectural verdict (Basalt's 3-layer token model is ahead of
Obsidian's flat namespace; 35 of 66 token families have no Basalt counterpart)
was recorded in `Basalt Improvisations/02-token-crosswalk.md`, deleted with that
folder. Only the per-token decisions survived in `parity/`.

## Verdict counts and vocabulary

51 rows: **11 match · 13 theme-choice · 4 differ · 10 formula/scale · 10 missing · 3 decided.**

- `match` — same literal on both sides.
- `theme-choice` — both literals step the same direction from the page colour;
  a theme difference, not a mapping defect.
- `differs` — literals disagree in direction; a real difference.
- `scale` — one side computes; a human decides.
- `missing` — we have no counterpart.
- `keep-ours` / `reject` — decisions, not defects.

## Real differences (`differs`)

| Reference token | Ours | Decision | Why |
| --- | --- | --- | --- |
| `--font-ui-smaller` (12px) | `--sat-type-label` (11px) | **open — decide** | The one row where we are *smaller* than the reference on a text step. Check readability of tab labels, gutter and status bar. |
| `--inline-title-size` (1.618em) | `--sat-editor-title-size` (2em) | **keep-ours** | Our note title is the page's primary heading; no separate H1 above it. |
| `--font-monospace` | `--sat-font-mono` | **keep-ours** | We bundle JetBrains Mono; the reference's first two slots are user-override placeholders. |
| `--font-text` | `--sat-font-sans` | **keep-ours** | Same family, different packaging; we do not ship the variable build. |

## Gaps (`missing`) and their decisions

| Reference | Value | Decision |
| --- | --- | --- |
| `--size-4-2` | 8px | **add** — largest source of hardcoded literals (63 inline `px`/`rem` in the editor tree) |
| `--size-4-3` | 12px | **add** |
| `--size-4-4` | 16px | **add** — reference uses it as the code-block start inset; we hardcode 16px |
| `--size-4-5` | 20px | **add** |
| `--size-4-6` | 24px | **add** |
| `--code-size` | 0.875em | **add** — we hardcode this in the inline-code theme |
| `--font-smaller` | 0.875em | **add if** spacing work touches the type scale; otherwise leave |
| `--background-modifier-hover` | `color-mix(in oklch, white 6.7%, transparent)` | **keep** — hover tints are per-component by design; a global token would flatten them |
| `--scrollbar-thumb-bg` | themed | **keep** — scrollbars are styled per-surface; revisit only on a user contrast report |
| `--code-border-width` | 0px | **match by absence** — recorded so nobody "fixes" a non-problem |

4px already exists as `--sat-spacing-xs`. Adding the missing steps 8–24 gives a
single place to tune UI density.

## Deliberate divergences

- **Callouts** — denser layout with a per-type token family
  (`--sat-callout-<type>-{bg,border,icon}`). The reference's single
  `--callout-color` cannot express per-type icons. Its `--callout-border-width:
  0px` is likewise intentionally not copied.
- **Tables** — our chrome sizes columns from content and owns drag/add
  affordances; the reference's `--table-column-min-width: 6ch` would fight that.
  Cell vertical alignment is set in our table theme, not via their token.

## Measured surfaces (theme `osaka-jade`, dev app + fixture note)

- **Table cell vertical padding is double:** reference `4px 8px`, ours `8px / 8px`.
- Inline code: 14px font, 4.2px horizontal padding, 4px radius and code-block
  line-height/inset/radius all match. Vertical padding 4.2px vs 2.1px needs a re-read.
- Code-block height invariance (one line in both caret states) fixed in `a169fcdb`.
- Copy flair is slightly tighter by design (`top 4px`, `right 8px`, `padding 3px 8px`).
- **Highlight colour is undecided:** reference pale yellow `#e0de71` at 30%;
  ours a theme-accent tint at 30%.
- **Not yet measured:** callout and blockquote paddings — they live in TypeScript
  theme objects, not tokens, so they need a computed-style dump with the fixture
  open.

## Provenance

The raw data (973 dark / 969 light resolved Obsidian custom properties, 408/191
class-name lists, 18 computed surfaces) and the five generator scripts were
deleted with `parity/`. The resolved tokens depend on the external checkout
`/home/pranav/Projects/obsidian-bundle-recovered`; if that disappears, the raw
snapshot is not recoverable, but none of the decisions above depend on it. The
`dump-computed` tool used raw CDP/WebSocket and conflicted with the agent tool
layer rule — any future live measurement should use `scripts/agent/` instead.
