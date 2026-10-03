# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/018) auto-load; this file
> only tracks the active workstream. Completed work lives in `docs/STATUS.md`;
> ADRs are the decision record. Delete/rewrite freely — it's a scratchpad
> with authority only over "what are we doing right now".

---

## Active — docs website (2026-10-03)

`website/` scaffolded: Docusaurus 3, 27 stub pages, green (build + lint + tsc).
**Read `docs/basalt-docs-website-handoff.md` first** — framework/versioning/
deploy/workspace decisions and the full IA live there; do not relitigate.
Search question closed (user, 2026-10-03). Next: fill stub content from
ADRs/`docs/STATUS.md` per the IA, then Cloudflare Pages deploy.

## Charted — frontier

Last shipped (2026-09-27, commit `14a567f2`): docs sync after ADR-058 iframe
leaf UI, ADR-059 core calendar Markdown notes, Pomodoro Clock, theme picker
T1–T5, and boot-perf fixes. Status: `docs/STATUS.md`.
Map: `docs/wayfinder/plugin-system-map.md`.

**Next candidates (unblocked):**

1. **Track 1 Phase 2** — host renderer-by-id, live event-driven widget updates,
   iframe embeds. **Parked** until a real plugin needs it (no speculative build).
