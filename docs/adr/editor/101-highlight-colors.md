# ADR-101: Highlight Colors — Emoji Marker, One Color Table, One Opening Palette

**Decision (TL;DR):** A highlight's color is an emoji at the start of the highlight (`==🔴text==`), exactly as Obsidian stores it. **One** color table in `packages/editor` drives the writer, the floating toolbar, the command menu and the composer palette. Typing the **opening** `==` auto-creates the closing pair and offers the palette; the pair that closes a highlight neither auto-pairs nor opens the palette.

## Status

Accepted (2026-11-12). Extends ADR-099 (composer surfaces) and ADR-012 (decoration pipeline).

## Context

Three half-copies had grown around highlight colors: the emoji→class map in `input/formatting.ts`/`preview/inline-marks.ts`, the floating toolbar's popover, and the `editor:highlight-*` command entries. Their labels, order and behavior drifted. Two concrete defects:

- The toolbar's **Default** entry called `formatHighlight(view)` with no color, which *unwrapped the whole highlight*. "Default" means "the theme's default color", not "remove the highlight".
- `==` had no auto-pairing. An earlier auto-pair implementation was removed (`abe01d7e`) because it paired on the first stroke and produced `====`; tildes and dollars had the same bug.

Obsidian 1.14 added color highlights: a color emoji at the start of a highlight, a suggestion when typing `==`, and an inline swatch when the cursor overlaps a highlight.

## Decision

### 1. One table, one writer

`HIGHLIGHT_COLORS` in `input/formatting.ts` is the single list: `{ id, label, marker, swatch }` for Default, Red, Orange, Yellow, Green, Blue, Purple. `HIGHLIGHT_COLOR_BY_EMOJI` and `COLOR_EMOJIS` derive from it (squares stay accepted for notes written by other tools; Basalt writes the circles).

- `highlightColorChange(state, node, color)` — the marker swap: remove any existing emoji at `node.from + 2`, insert the new one (nothing for `default`).
- `findHighlightNode(state, pos)` — nearest `Highlight` containing *or ending at* `pos`, so a caret right after the closing `==` is inside.
- `highlightColorAt(state, pos)` — the color at the caret; also reads `==🔴|` while the highlight is still unclosed.
- `formatHighlight(view, color?)` — with a color: swap the marker on an existing highlight, wrap the selection otherwise; `default` on an existing highlight removes the marker and keeps the highlight. Without a color: toggle, unchanged.

### 2. `==` pairs on the second stroke, and only where it opens

A two-character delimiter cannot pair on the first stroke (that produced `====`). The delimiter engine creates the pair on the **second** stroke: typing `=` at an empty cursor inserts a plain `=`; the next `=` inserts the closing pair and leaves the caret between them (`==|==`).

Whether that second stroke pairs is decided by **delimiter parity on the line**: an even number of `==` delimiters before the pair means it opens a highlight; odd means it closes one. A closing pair is left alone, so `==text` + `==` produces `==text==`, not a stray empty highlight. Code, math and HTML are excluded; typing a `=` immediately before an existing `==` skips over the pair.

### 3. The palette is a composer flow, and only for the opening

`highlight-color` is a composer flow (ADR-099): eager, `caretAnchored`, `closeOnPick`, one `swatches` step. It is opened when an **opening** `==` is typed — not on the closing pair. A pick applies the color and **closes the palette in the same transaction** (one undo step); one color per interaction. The step marks the current color, writes through `highlightColorChange` with `keep-caret`, and `default` clears the marker. The floating toolbar palette is the "try colors" surface and stays open.

The floating toolbar's highlight popover uses the same table and the same writer, renders the labeled swatch rows, stays open across picks, and marks the current color. Swatch dots use the solid `--sat-accent-*` roles; the `--sat-highlight-*` mixes are 30% transparent backgrounds and read as dull grey in a menu. The current-color check uses `--sat-accent-fill`.

### 4. Presentation is already shared

Live preview colors via `.cm-live-highlight-{color}` and hides the emoji together with the opening `==` when the caret is outside the span (`preview/mark-hiding.ts`); reading mode and PDF use the same collector. Both read the one table.

## Consequences

- A color added to `HIGHLIGHT_COLORS` appears in the palette, the toolbar and the command menu at once.
- Auto-pairing `==` changes typing behavior: a stray empty pair can be created when `==` is typed at an even position, and a deliberate `==` pair must be preceded by an odd count. The parity rule is the one place that decides "opening vs closing"; the delimiter engine and the palette trigger share it, so they cannot disagree.
- The emoji lives in the document text: search, copy and reading output include it, exactly as in Obsidian. Hiding it is a decoration concern, not a storage one.
- Out of scope: an inline swatch affordance when the caret merely lands inside an existing highlight (Obsidian shows one). The toolbar and the `==` palette cover the write path.
