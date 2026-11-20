# ADR-104: One Markdown Renderer (No Shadow Containers)

**Decision (TL;DR):** Editable surfaces render markdown only through the CM
decoration pipeline. The only static markdown→DOM renderer is the inline-only
`markdown/` module used by table cells. Callouts are line-decorated blocks,
not a body widget.

**Status:** Accepted (2026-11-13); amended 2026-11-19 (callout parity: fold is
view state, header title is inline markdown, one type table, rows tile the
card, type-derived title fallback)
**Supersedes:** the callout body widget and the string cell renderer
**Extends:** ADR-012 (decoration pipeline), ADR-015 (block widget registry),
ADR-026 (syntax registry), ADR-032 (math)

---

## Context

Two containers re-implemented markdown instead of using the grammar:

- **Callout body** — `block-widgets/callout-render.ts` parsed the stripped
  body with a second renderer and emitted raw text for every node it did not
  know. Display math after a paragraph line, GFM tables, mermaid, embeds,
  footnotes, nested lists, and nested callouts all degraded.
- **Table cells** — `block-widgets/table-html.ts` rendered cells with regex
  substitutions for wikilinks, bold, italic, and code. Math, highlight,
  strike, links, and footnotes stayed literal. The collector also stopped its
  walk at `Table`, so even the CM inline handlers could not reach a cell.

Both are the same defect: a container that renders markdown without the Lezer
tree drifts from the grammar, silently, one construct at a time. The honest
contract is a single parser and a single renderer per surface kind.

## Decision

1. **Editable markdown surfaces use the CM pipeline.** The walk
   (`preview/collector/`) is the renderer: headings, marks, math, tables,
   mermaid, embeds, query widgets, and plugin widgets all render there.
2. **Callouts are line-decorated blocks.** The handler
   (`preview/callouts.ts`) paints line classes, replaces only the header line
   with a widget, and leaves the body as real editable lines. Nested callouts,
   tables, math, mermaid, embeds, and query fences therefore work by
   construction. A callout header ends its paragraph
   (`syntax/callouts.ts`, `endLeaf`) so a table directly under the header
   parses.
   - **The header control is Obsidian's, exactly one.** `> [!type]` paints a
     title row with no fold affordance; `> [!type]-`/`+` is the only fold, its
     chevron sits right after the title (rotated while collapsed). A chevron
     click toggles a `StateField` override keyed by header line start
     (`preview/callout-fold.ts`, Obsidian's `is-collapsed`), so the note keeps
     its authored marker and the override wins for the session. The type is
     everything up to `]`, so `[!Clean eating]` is a *type*, not a title: the
     authored title renders through the inline renderer (`**bold**`,
     `[[Note]]`, `` `code` ``; empty stays empty), the class is Obsidian's
     `data-callout` value, and an unknown type falls back to note tokens in
     CSS, never through an alias table. Header lines stay fold-owned so
     generic chrome adds nothing there.
   - **One type table drives card, glyph, and classes.**
     `preview/callout-data.ts` lists every documented type with its glyph
     (shared lucide registry, Obsidian's sprite) and its `--sat-callout-*`
     tokens; `callout-theme.ts` derives both class families
     (`cm-callout-<type>`, `cm-callout-under-<type>`) from it, so a new type is
     one row. Geometry follows Obsidian's `.callout`: no border, 12px card
     padding with 24px on the leading side, 4px radius, 10% tint, and the
     accent drives icon, title, and nested edges.
   - **Block widgets inside a callout stay inside the card.** A widget root is
     a sibling of `.cm-line`, so the kernel wraps it in a shell
     (`blockShellClassFacet` → `cm-block-shell cm-callout-shell
     cm-callout-<type>`) and the shell paints the card background and inset
     across the replaced rows — including the closing row's bottom edge
     (`cm-callout-shell-last`), since line classes never reach a replaced line.
     The card paints across every row, nested callouts included; a nested
     callout keeps the parent background and draws its own card as a 16px
     inset pseudo-element, so one line never carries two card colours. A
     nested construct's own card (fenced code) is likewise inset, never
     full-bleed against the container edge.
   - **Rows tile the card.** The card is painted by every row it spans, so a
     row is a slice, never a card. Four measured defects came from treating a
     row like a card, and each rule below traces to one of them:

     | Symptom (measured) | Cause | Rule |
     |---|---|---|
     | 86px header row, title pinned to its top | the header is an inline replace of the whole line; CodeMirror pads it with cursor buffers on both sides, each a full line box | hide `.cm-widgetBuffer` on callout header rows (35px: 12px padding + 23px title); the header dispatches its own caret, and a caret on the line reveals the source |
     | 26px empty row above a nested/widget shell | the kernel anchors a block widget at the source line's end, so the concealed source line stays in flow | a row holding only a concealed span and followed by a callout shell collapses to `height: 0; overflow: hidden`; the rule stops matching when a caret reveals the raw source |
     | 5–6px gap and hairline under nested cards and code cards | first/last rows inset their pseudo (`top`/`bottom: 6px`) to fake a cap, and rows bled a 1px shadow to mask fractional seams | caps come from contiguous rows: first/last pseudo start at the row bounds and no seam shadow is painted; a nested card rounds only its true first/last row |
     | display math floating in a double-padded box | math keeps its standalone card padding inside a card that already has padding | constructs inside the card drop their standalone vertical padding; the container owns spacing |

     Obsidian reference (`app-1.15.0.css`, `module-6234`): `.callout` is one
     box (`padding: 12px 12px 12px 24px`, 10% `color-mix` tint, 4px radius,
     `margin: 1em 0`), `.callout-title` is one flex row with `gap: 4px`, and
     `.callout-fold` is inserted after the title only for `[!type]±` — there
     is no control at the card's right edge and no fold for a bare marker. A
     title-less marker renders the type as the title (`replace(/-/g, " ")`,
     first letter uppercased), so `[!clean-eating]` shows "Clean eating".
   - **Open root fix (not taken).** The phantom source row and the buffer
     suppression are both consequences of anchoring a full-block widget at a
     line boundary while keeping the line. The kernel could instead emit one
     block replace over `[firstLine.from, lastLine.to + 1)` for sources that
     own whole lines, removing the line from flow; row chrome then comes from
     the shell alone. That deletes the collapse rule, but it also deletes the
     caret target that reveals source on click, so it needs a reveal design
     before it replaces the per-row model.
   - **Fold chrome stays line-scoped.** Obsidian shows folds in a gutter;
     Basalt's inline chevron marks foldable body lines, and a callout's own
     fold belongs to the authored marker. That divergence is deliberate: the
     body stays editable, so its list folds stay reachable.
   - **Hover chrome is an overlay.** A run of lines has no wrapper element, so
     `callout-chrome.ts` draws one absolutely-positioned ring around the
     outermost measured callout and hosts the `</>` chip. Ring and chip have
     different owners: the ring is the container's, the chip is the edit
     unit's — a nested widget keeps its own chip (an `events: "own"` widget is
     atomic and ignores DOM events, so its chip is the only door to its
     source), and the callout chip is shown only over the callout's own lines.
   - **Raw mode stops the walk.** `callout-raw.ts` stores the raw callout
     ranges; the handler returns `collapsed` for those, so the header widget,
     inline marks, math, tables, and query widgets all stay as source text.
     Toggling the chip flips the range; edits map the stored positions.
3. **The only static renderer is inline-only.** `markdown/` walks the same
   Lezer tree and renders the node set a table cell can contain: marks, code,
   wikilinks/embeds, links, images, math, footnote refs, escapes. It parses
   with `createBasaltGrammar({ scope: "fragment" })`, so document-only
   parsers (frontmatter) do not claim fragment position 0.
4. **Unknown nodes are loud.** The static renderer records unhandled node
   names; the parity tests assert the set is empty.
5. **Enforcement is executable.**
   - `tests/parity/matrix.ts` renders every grammar construct in body,
     reading, heading, list, blockquote, callout, nested callout, table cell,
     and table header. A construct missing from a container fails.
   - Every `SyntaxManifest.nodeNames` entry must be covered by a matrix case.
   - `basalt/no-adhoc-markdown-renderer` (oxlint) fails a new `innerHTML`
     markdown sink outside the reviewed allowlist.

## Consequences

- The callout card is built from line decorations; the body is editable in
  place (Obsidian's model), not a click-to-reveal widget.
- Table cells can never drift again: adding a syntax to the grammar makes the
  cell renderer handle it or the parity test fails.
- A table inside a doubly nested blockquote still does not parse as a `Table`
  in the Lezer grammar. That is a parser limitation, pinned by a dedicated
  gap test so it fails when the parser gains support.
- Query/plugin block widgets render inside callouts because the body is part
  of the normal walk.
- The legacy callout widget, its body renderer, its theme, the table string
  renderer, and `renderInlineCell` are deleted; there is no compatibility
  path.
