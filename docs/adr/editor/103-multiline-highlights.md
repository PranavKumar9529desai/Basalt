# ADR-103: Multi-line `==` Highlights — Paragraph-Scoped Pairing, One Range, One Rendered Block

**Decision (TL;DR):** A `==highlight==` pairs across soft line breaks inside **one paragraph**, so `==🟡 color` / body lines / `==` on its own line is a single highlight. One inline parser, one `Highlight` node, one mark range (the view splits it per rendered line), at most one replace for the closer's own line. The opener/closer parity is counted over the containing inline block, in the text gaps between its children.

## Status

Accepted (2026-11-12). Amended (2026-11-12) after verifying Obsidian 1.15.0's shipped parsers and the CM6/Lezer contracts. Extends ADR-102 (a line of exactly `==` is not a setext underline; Enter commits a stranded closing run), ADR-101 (highlight colors), ADR-026 (syntax registry), ADR-012 (decoration pipeline), ADR-085 (window-scoped presentation), ADR-061 (no geometry churn during selection).

## Context

ADR-102 made a stranded `==` line survivable. The highlight itself was still single-line by construction: `syntax/highlight.ts` scanned ahead for a closer and aborted the scan at a newline. That limit was self-imposed:

1. `MarkdownParser.parseInline(text, offset)` receives the whole leaf-block content, newlines included. Inline parsing was never per line.
2. `InlineContext.resolveMarkers` compares a delimiter's type object by reference, so a delimiter may span any distance inside the leaf as long as the type object is a module constant.

Parity against Obsidian was verified, not assumed:

- **Obsidian 1.15.0 Live Preview** (forum report 121688, reproduced in a sandbox vault on 1.14.5–1.15.1): `==a\n==b==` highlights `a`, closes at the `==` starting line 2, and leaves `b==` as text; `==a ==b==` closes at the `==` after the space. Pairing crosses soft line breaks.
- **Obsidian 1.15.0 Reading view** (`app.js` extracted from the installed bundle): the `mark` inline rule scans across `\n` with no newline abort, but rejects a closer whose preceding character is whitespace, rejects `====` as an opener, and its setext tokenizer accepts a line of `=` as an H1 underline. It is a **different parser** from Live Preview and disagrees with it.
- Consequently the closer-alone form `==🟡 color … \n==` is **not** an Obsidian document form — Reading view produces no mark for it. It is Basalt's, and it parses only because ADR-102 deviates from CommonMark for exactly two `=`.
- **Blank-line spanning is not supported in either view**: inline parsing is leaf-scoped and a blank line ends the leaf.
- `@lezer/markdown` discards unmatched delimiters during marker resolution, so an unclosed `==` leaves **no node**. Parity cannot be derived from the tree alone.

Basalt uses one grammar for edit, reading, and PDF. The parity target is Obsidian's **Live Preview**; the Reading-view divergences are documented, not copied.

## Decision

### 1. Scope is one paragraph

A highlight spans soft line breaks and stops at a blank line. A blank-line span would require a block-level node and a second tree shape for one construct; rejected.

### 2. Pairing is the delimiter model

`syntax/highlight.ts` adds every `==` with `open = close = true` and no lookahead (`addDelimiter(HighlightDelim, pos, pos + 2, true, true)`). `HighlightDelim` stays a module constant. An unmatched delimiter resolves to nothing, so `==unclosed` stays plain text and single-line behavior is unchanged.

A closer stranded on its own line parses only because `syntax/setext-guard.ts` keeps a line of exactly `==` out of the setext heading parser (ADR-102).

### 3. Opener/closer parity is a gap scan over the containing inline block

`isOpeningHighlightDelimiter` (`input/formatting.ts`) resolves the **containing** inline block (`Paragraph`, `ATXHeading1-7`, `SetextHeading1-2`, `TableCell`) from `pairStart`, then counts `==` only in the text gaps between that block's inline children:

- opaque subtrees (code, math, HTML, wikilinks, embeds, URLs, autolinks, escapes, typed fences) are skipped — a `==` inside them is literal text;
- a closed `Highlight` subtree is skipped — a matched pair contributes two delimiters, so parity is unchanged;
- container blocks (list, blockquote, table) are never the counting scope.

This fixes three defects of the first implementation: resolving the block above the pair misclassified a pair that starts a new paragraph after a heading or fence; `resolveInner(pos, -1)` classified a `==` right after inline code as "inside" it; and per-hit tree resolves plus a full-paragraph slice allocated per `==`. Cost is one pass over the block's inline children, paid only on `=` keystrokes. The auto-pair engine (`input/delimiter-engine.ts`) and the color-palette trigger (`composer/highlight-trigger.ts`) share this function; the palette's `canStart` asks the blocked check instead.

`isHighlightBlockedAt` blocks a position only when it is *strictly inside* an opaque node: at either edge the caret inserts before or after the node, not into it, so a pair typed immediately after inline code is not mistaken for one inside it (and the reverse edge stays available too). The one exception is a top-level block that ends at the document end (an unclosed fence), which has no "after": its end still counts as inside.

### 4. Decorations: one mark, at most one replace

- **One** `Decoration.mark` over `[from, to)` with the color class and, when multiline, `cm-live-highlight-multiline`. CM splits a mark on line boundaries itself; no consumer loops over lines.
- The multi-line class renders a **continuous band**: `padding-inline: 0; border-radius: 0`. The first and last lines that carry rendered content get `cm-live-highlight-start` / `cm-live-highlight-end`, which restore the outer padding and rounded caps. When the closer sits alone on its line it collapses into the line above, so that line carries the closing cap; while the caret is on the revealed closer line, the cap stays one line above (the revealed `==` fragment has square edges — a transient editing state). Two line classes per highlight, not one per line.
- The closer's own line is **line-granular**: revealed (`cm-live-inline-mark`) while the caret is on that line, otherwise one `Decoration.replace` over `[line.from - 1, line.to]` (newline + the entire line, prefix and trailing spaces included). The replace crosses a line break, so it must come from the state field (`livePreviewField`), never a view plugin. Collapsing the whole line means a blockquote `>` prefix or indentation disappears with it instead of leaving a phantom quoted line.
- Every `HighlightMark` of a multi-line highlight is line-granular — opener, a closer alone on its line, and a closer sharing its line with text — so typing on line 15 does not re-render line 1. Single-line highlights keep the span-granular reveal.
- The closer reveal rides `activeLine`, which ADR-061 clears for non-empty selections and pointer holds: dragging or Shift-selecting never reflows the block.
- `outerDecorations` is deliberately **not** used: verified in a real view, a nested `**bold**` does not split the highlight span (one `.cm-live-highlight` element contains the `.cm-live-strong`), so the extra facet buys nothing.

### 5. One parser, one source of truth

Every writer reads the same tree: `findHighlightNode`, `highlightColorAt`, `highlightColorChange`, `formatHighlight`, `clearFormatting`, the palette flow, and the callout renderer. `isMultilineHighlight` and `isCloserAloneOnLine` live beside the other highlight helpers in `input/formatting.ts`; no new abstraction module, no second node kind.

### 6. Reading mode, PDF export, and the popover preview

All three consume `readingExtensions` and therefore the same decorations (PDF/print forces `previewBuildModeFacet` document mode). There is no HTML serializer. The only `<mark>` producer is the callout-body renderer (`block-widgets/callout-render.ts`), whose `Highlight` always sits inside one `Paragraph`, so a `<mark>` can never wrap a block element.

**Update (ADR-104):** callout bodies are CM lines now; `block-widgets/callout-render.ts` is deleted. The `<mark>` producers are the CM highlight decoration and the inline `markdown/` renderer used by table cells — both still paragraph-scoped, so the invariant holds.

## Consequences

- `==a\nb==`, `==a\nb\nc==`, and the closer-alone form parse as one `Highlight`; `==a\n\nb==` does not. A closer on its own line inside a blockquote collapses with its prefix.
- Cost is independent of span length: measured window builds of 0.088 ms (3-line highlight) and 0.132 ms (300-line) on a 20k-line note; one range each.
- The parity scan is one pass over the paragraph's inline nodes (measured 0.59 ms for a pathological 500-pair paragraph), paid only on `=` keystrokes.
- Reading mode and export render the identical geometry; the integration probe asserts only inline elements inside the highlight.
- Known behavior: pressing `End` (or clicking past the last text) on the merged line places the caret at the end of the hidden closer and reveals its line. This is inherent to merging the closer line; it is pinned by a test rather than suppressed.
- Limitations: a highlight whose closer is beyond the current parse prefix cannot exist yet (the parser has not seen it) and appears when the background parse reaches it; the closer line's gutter number disappears while collapsed; a multi-cursor on the closer line reveals only through the main selection.
- Typing the closer on its own line still passes through a one-keystroke state where a single `=` is a valid setext underline (ADR-102 guards only `==`); accepted as a transient.
- Pre-existing divergences, out of scope: `====` opens an empty highlight in Basalt but not in Obsidian; `===marked===` and `==>x==` differ from both Obsidian views; the callout renderer emits raw `==🟡` marks (tracked separately).
- `formatHighlight` refuses to wrap a selection that leaves one inline block (a blank line, a heading/list/table boundary) or that only partly overlaps an existing highlight: those would write `==` pairs the parser cannot resolve, or rewrite block structure. Recoloring applies only to a highlight that fully contains the selection (or to the caret's highlight when the selection is empty).
- Coverage: `tests/syntax/highlight.test.ts` (trees, blank-line boundary, setext regression), the registry fixture, `tests/input/formatting.test.ts` (container-scoped parity, inline-code boundary, escaped and wikilink delimiters, multi-line wrap/color swap/unwrap), `tests/input/delimiter-engine.test.ts`, `tests/input/editor-keymaps-and-authoring.test.ts`, `tests/preview/inline-marks.test.ts` (band caps), `tests/preview/mark-hiding.test.ts` (collapse, prefix, trailing spaces, ADR-061 gate, mark granularity), and `tests/integration/multiline-highlight.test.ts` — a real `EditorView` asserting geometry, fragment count, caps, `End`, arrow stepping, selection stability, deleting a delimiter, typing the closer, Enter, reading mode, and a document-mode (PDF/print) build.

## Alternatives rejected

- **Block parser emitting a `Highlight` block node.** Duplicates construction (or adds a second node kind), needs composite handling for lists/blockquotes, and gives one visual construct two tree shapes.
- **Post-parse node synthesis in the decoration pass.** A second parser: every writer reads the tree, so a decoration-only span would disagree with all of them.
- **Per-line mark or line-class decorations.** O(span lines) ranges rebuilt every transaction; a line class also paints the whole line box and cannot start or end mid-line.
- **A block wrapper or a block widget to draw one box.** Wraps whole lines — the exact "block element inside a highlight" failure — and kills inline editing.
- **Whole-document stateful pairing (across blank lines).** Impossible at the inline layer; would require the block node above.
- **AST-only parity.** Unmatched delimiters leave no node, so parity would flip.
- **Matching Obsidian's Reading-view parser.** One grammar serves both surfaces; its whitespace-preceded-closer and `====` rules would break editor authoring.
- **`outerDecorations` / a zero-height block replace for the closer.** The first is unnecessary (verified no split); the second changes the line model and needs its own probe before adoption.
- **A second HTML serializer for reading/export.** Reading and PDF are CM6 plus decorations, not HTML.
- **Keep single-line and add a fence-like highlight syntax.** Contradicts the stored form and the emoji-at-the-start color layout of ADR-101.
