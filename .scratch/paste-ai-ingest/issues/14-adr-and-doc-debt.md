# 14 — ADRs and Tauri-era doc reconciliation

**Type:** task
**Status:** resolved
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

## Answer

- `docs/adr/editor/105-paste-ingest-and-normalization.md` — host clipboard ingest,
  the pure `basalt-paste` crate, four lanes + precedence, the normalization order,
  provenance (fingerprints non-load-bearing), plain-text-first/async-upgrade/one-undo,
  and deletion of the JS Turndown path with its test and dependency.
- `docs/adr/editor/106-html-widget-embedding.md` — `app://` origin, prod CSP with
  per-directive justification, `widget://` privileges, opaque-id mapping, sandbox set,
  response CSP with `frame-ancestors app:`, navigation guards, asset-lane rules. The
  measured Electron 45 probe table lives here exactly once; ADR-105 links to it.
- Amendments (dated 2026-11-13, surgical): 019 (only the HTML-file-embed scope clause
  superseded), 041 (clipboard is Electron-main; arboard/CEF historical), 050
  (`convertFileSrc` prose historical; `protocol.handle` is the mechanism), 084 (CEF
  codec prose historical; `html` row constraints).
- `docs/adr/editor/index.md` updated (105/106 added, plus the previously unlisted 101).

Verified: 105/106 numbering unique (104 was the max), relative links resolve, probe
table appears once, `oxfmt --check` clean on the touched files. Commit `22e7041d`.
