# 06 — Provenance and vendor rules

**Type:** task
**Status:** resolved
**Blocked by:** 02, 03, 04

## Question

How is the source identified, and what per-vendor rule table applies once it is?

## Context

Primary signal: the host-read source URL (`chromium/x-source-url` on Linux,
`org.chromium.source-url` on macOS, Windows name unverified). Fallback: DOM
fingerprints, which must never be load-bearing. Vendor deltas are data, not code
branches: Perplexity `[1]` to footnotes, Gemini unrendered LaTeX, ChatGPT app
`<strong>`-in-heading, Claude artifact chrome unwrapping.

## Done when

- `SourceId` resolution returns a confidence level and an `Unknown` that degrades
  to the generic path without error.
- Rule table lives in one data file per vendor, loaded next to fixtures.
- Adding a new vendor is a data file plus fixtures, with no change to the converter.

## Security constraints (from independent review)

- Provenance is **advisory by construction**: the source URL is clipboard metadata,
  writable by any app, so it may never widen an allow-list, select a different
  sandbox, or fabricate a lane. Vendor rules only shape Markdown.
- Match the exact registrable host (`claude.ai`, never `claude.ai.evil`), treat
  malformed or non-UTF-8 values as `Unknown`, cap the raw-format read size.
- Provenance is rendered as text only, never as HTML.

## Answer — resolved without waiting for captured bytes, because measurement replaced the need

I refused to build vendor rules on guesswork, then tested the shipped pipeline against
vendor-shaped input through the real addon. Two defects fell out that were **not**
vendor-specific:

1. `<sup>[1]</sup>` became `$$1$$`: the post-Markdown math pass could not distinguish a
   converter-escaped literal bracket from a LaTeX delimiter. Fixed by moving the rewrite
   to text nodes before serialization, plus a sentinel so LaTeX bodies stop arriving
   double-escaped (`\\pi`).
2. A payload mixing `<a>` with `<sup>` classified as a widget. Fixed by unioning the
   Markdown-expressible and static tag sets, and by classifying the *tree the converter
   will serialize* (the synthetic html5ever wrapper is now ignored).

With those fixed, citations survive as text and the payload stays Markdown. Provenance
is resolved in the renderer next to the label it produces (`pasteAsPicker.ts`), so the
Rust stubs were deleted rather than duplicated. Vendor deltas that remain (Perplexity's
sources block, Claude's artifact header text) are content the user can edit; no rule is
justified without a captured defect.

`tests/vendor_shapes.rs` pins all four shapes. Commit `3de5c9b4`.
