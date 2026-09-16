---
id: T3
type: grilling
status: open
assignee:
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T3 — Plugin marketplace scope

## Question

What does v1 plugin distribution look like?

- (a) **Obsidian model** — GitHub releases + a registry JSON; in-app "Community plugins" browse + one-click install; automated safety scanning; user-initiated updates. Proven; rides on existing infra.
- (b) **Minimal** — zip install from local disk / drag-drop; no registry; no discovery. Smallest launch surface.
- (c) **Both** — local install first, registry later.

Sub-questions: who reviews (automated scan only vs a human gate), what safety signals show in-app, updates auto-checked or user-initiated, does the manifest carry `fundingUrl`-style metadata.

**Resolve:** v1 distribution channel, review/trust model, update policy.

## Resolution

*(filled when worked — grilling session with the user)*

## Context pointer

*(one-line gist appended to map Decisions so far upon close)*