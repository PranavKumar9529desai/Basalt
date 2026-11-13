# ADR-104: One Markdown Renderer (No Shadow Containers)

**Decision (TL;DR):** Editable surfaces render markdown only through the CM
decoration pipeline. The only static markdown→DOM renderer is the inline-only
`markdown/` module used by table cells. Callouts are line-decorated blocks,
not a body widget.

**Status:** Accepted (2026-11-13)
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
   - **Block widgets inside a callout stay inside the card.** A widget root is
     a sibling of `.cm-line`, so the kernel wraps it in a shell
     (`blockShellClassFacet` → `cm-block-shell cm-callout-shell
     cm-callout-<type>`) and the shell paints the card background, border, and
     inset across the replaced rows — including the closing row's bottom edge
     (`cm-callout-shell-last`), since line classes never reach a replaced line.
     The card paints across every row, nested callouts included; a nested
     callout keeps the parent background and draws its own card as a 16px
     inset pseudo-element, so one line never carries two card colours. A
     nested construct's own card (fenced code) is likewise inset, never
     full-bleed against the container border.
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
