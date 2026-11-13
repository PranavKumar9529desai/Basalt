# 02 — Clipboard fixture corpus (HITL)

**Type:** task
**Status:** open
**Blocked by:** none

## Question

What does the clipboard actually carry, per source and per OS, when a real user
copies from Claude, ChatGPT, Gemini, and DeepSeek?

## Context

Every vendor rule must be justified by captured bytes, not by guesswork. The
agent cannot log into those products; the human captures, the agent records.

## Done when

- For each of the four sources, on Linux: `text/plain`, `text/html`, and the
  `chromium/x-source-url` payload saved under `.scratch/paste-ai-ingest/fixtures/<source>/`
  for at least these shapes: a long answer with headings, a table, a code block,
  math, a Mermaid diagram, an inline chart or visual.
- One file per capture recording: source, OS, browser, selector (`Copy` button vs
  select-and-copy), and whether the source URL flavour was present.
- Windows and macOS captures recorded as a separate follow-up list.

## Status: optional upgrade, not a gate

Nothing waits on this. The pipeline is pinned by `tests/vendor_shapes.rs` (hand-built
from the documented formats) and by the end-to-end probe against the real addon.

Captured bytes would still buy two things: the Windows/macOS source-URL format names,
and regression fixtures for the day a vendor changes its output. Recipe, two minutes
each: copy one long answer from each product, then in the app's dev console run
`await window.basalt.invoke('host_clipboard_read_payload', {})` and save the JSON under
`fixtures/<product>/`.
