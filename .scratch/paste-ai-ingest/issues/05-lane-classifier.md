# 05 — Lane classifier

**Type:** task
**Status:** open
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
