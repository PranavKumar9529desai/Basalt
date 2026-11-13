# 18 — Widget carving: one widget per interactive block, text as Markdown

**Type:** task
**Status:** resolved
**Blocked by:** 03, 05

## Question

A pasted chat response is mostly text, but one interactive card anywhere in it
currently sends the whole payload to `Lane::WidgetAsset`: the note becomes a
single HTML card and the text loses search, links and editing. Which blocks
should become their own HTML attachments, and what happens to the rest?

## Answer

`crates/basalt-paste/src/carve/` (`mod.rs`, `detect.rs`, `serialize.rs`) runs
before the asset lanes when classification would pick `WidgetAsset`:

- **Seed:** a control, canvas, frame, select/textarea, video/audio, a custom
  element (tag contains `-`), or an element with an interactive `role`. Task
  checkboxes (`input[type=checkbox]` inside a list item) are excluded — they
  convert to `- [x]`, and classification was fixed to stop treating them as
  executable (which made every pasted checklist a whole-document widget).
- **Owner:** climb through prose-free layout wrappers (`div`, `span`, `section`,
  `figure`, `article`, `header`, `footer`, `aside`, `form`) until a sibling
  paragraph/heading/list/table/quote/fence or direct text appears. The owner must
  be a block container; a bare canvas with no wrapper is not carveable.
- **Reject:** external `<script src>`, `<link>` or `<iframe>` (a widget has no
  network), or a subtree over 4 000 text characters (the owner swallowed prose).
- **Residue:** if less than 24 characters of text survive outside the islands,
  nothing is carved and the paste stays the whole-document widget it is today.
- **Position:** each owner is replaced by a `U+E001<index>U+E001` text sentinel;
  `U+E000` was already the math backslash sentinel, so the two cannot collide.
- **Document:** `<!doctype html>` + every document-level `<style>` block + the
  owner subtree, so the island keeps the vendor's generated CSS. A rendered
  diagram (an `<svg>` with text, `role="img"`, or an `aria-label`) is carved as
  an **SVG island** instead: the element is written as its own `.svg` with the
  namespace, and the embed is `![[diagram.svg]]`. Calls to carve also run for
  `InlineHtml`, so a diagram that is the only content still lands as SVG.
- **Assets:** planning moves after carving, so images inside islands are not
  downloaded as orphans (a widget cannot fetch them anyway).

Renderer: `noteIO` writes each island through `materialize_paste_artifact`
(attachment policy unchanged), then `replaceIslandSentinels` swaps each sentinel
for `![[path]]` in the text the paste extension inserts; a failed write drops
that island and one status line, keeping the surrounding Markdown.

Verified: crate tests (6 carve cases: card between paragraphs, card-only paste,
external script rejected, two islands ordered, task checkbox stays Markdown,
global style travels); N-API probe with a Claude-shaped fixture →
`lane: markdown`, 2 islands, heading/table/details preserved, no whole artifact.
