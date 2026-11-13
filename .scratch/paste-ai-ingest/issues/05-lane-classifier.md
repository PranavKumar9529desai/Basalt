# 05 — Lane classifier

**Type:** task
**Status:** resolved
**Blocked by:** 03

## Question

Given a pasted payload, which of the four lanes does it take, and what is the
exact precedence?

## Context

Lanes: (1) markdown, (2) inline HTML block (static, allow-listed, under ~16KB, no
document wrapper), (3) SVG asset (single `<svg>` root), (4) HTML widget asset
(anything with `<script>`/`<canvas>`/layout `<style>`, or static but large or
wrapped). Rules must be objective and vendor-agnostic; vendor identity only
influences rules, never the lane decision.

## Done when

- Classifier is a pure function with a table-driven test per boundary case.
- Boundary cases covered: 15.9KB vs 16.1KB static markup, `<svg>` with a `<script>`
  child, a fragment that contains one `<script>` tag, a full `<html>` document.
- The 16KB threshold and its rationale recorded; changing it is one constant.

## Security constraints (from independent review)

- The allow-list used for lane 2 is a **routing heuristic, never a security
  boundary**; say so in the module doc so no future reader treats it as one.
- The 16KB threshold applies to the HTML payload as received, and the whole paste is
  additionally capped (see ticket 07). Classification must be O(n) and must not
  parse twice.
- A pasted body at top-of-note is a test case (frontmatter synthesis, embed spoofing).

## Answer

Single O(n), quote-aware tag scan (`classify.rs`), precedence: executable markup or
document wrapper → `WidgetAsset`; svg root → `SvgAsset`; no tags or only
Markdown-expressible tags → `Markdown`; static-but-unexpressible under
`INLINE_HTML_MAX_BYTES` (16 KiB) → `InlineHtml`; anything else → `WidgetAsset`.

`STATIC_TAGS` is documented as a routing heuristic, never a boundary (DOMPurify owns
that). Attribute values containing `<script>` cannot fool the scan. 36 unit tests
cover the size boundary, svg-with-script, fragment-with-script, document wrapper and
the attribute case. Commit `75f699f5`.
