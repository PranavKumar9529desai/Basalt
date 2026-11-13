# 14 — ADRs and Tauri-era doc reconciliation

**Type:** task
**Status:** claimed
**Blocked by:** none

## Question

Which documents own which decisions after this effort, and what do we amend versus
rewrite?

## Context

New: ADR-105 paste ingest (Rust, lanes, provenance, normalization) and
ADR-106 HTML/widget embedding (scheme, sandbox, CSP, frame-ancestors, asset lane).
Amend: ADR-019 (supersede only its "Out of scope: HTML file embeds" clause; keep the
single-DOMPurify decision intact), ADR-041 (clipboard access is Electron-main, not
the Tauri plugin), ADR-050/084 (Tauri/CEF prose that survived the Electron port).
Every claim added must cite a measurement from this effort or a vendor doc.

## Done when

- Two new ADRs plus four amendments, indexed in `docs/adr/**/index.md`.
- The measured probe table appears once, in ADR-106, and is linked elsewhere.
- `AGENTS.md` status line updated only if it is the index-level truth.
