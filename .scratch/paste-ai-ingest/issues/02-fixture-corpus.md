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
