# 15 — End-to-end behavioural proof

**Type:** task
**Status:** open
**Blocked by:** 06, 07, 09, 11, 12, 13

## Question

What is the single scenario that proves the whole pipeline works on a real paste?

## Context

AGENTS.md forbids declaring success from compilation. This ticket runs the actual
scenario against a running app and records artifacts.

## Done when

- Scenario A: paste a Claude answer with headings, a table, math, a Mermaid block,
  and a chart. Result: clean markdown, `$...$` math rendered, mermaid rendered,
  chart materialized as `![[chart.svg]]` or a widget card, one undo step restores
  the exact pre-paste bytes.
- Scenario B: paste a ChatGPT answer with `\( \)` math and an image. Result: math
  normalized, image saved as an asset (or the URL plus a warning if the host is not
  allowlisted).
- Scenario C: open the widget card. Result: sandboxed view runs, no network egress,
  `asset://` fetch fails, source toggle works.
- Each scenario recorded with before/after note bytes and a screenshot; failures
  reported as failures, not worked around.

## Scenario coverage (destination parity)

Add Scenario D (Gemini) and Scenario E (DeepSeek): paste a response containing
rendered LaTeX and a table, assert `$...$` math renders and the table survives; note
the observed unrendered-LaTeX behaviour Gemini documents. The destination names four
sources, so verification names four sources.
