# Docs — How to Find Things

Quick index over `docs/`. For the domain vocabulary, read [`CONTEXT.md`](../CONTEXT.md) at the repo root.

| Question                                   | File                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------- |
| What's the active workstream?              | `CURRENT_WORK.md`                                                    |
| What's the feature-ship status?            | `STATUS.md`                                                          |
| Why was decision X made?                   | `adr/README.md` (one-line index) → full `adr/NNN-*.md`               |
| What are the coding rules?                 | `../CONVENTIONS.md` (hard rules) → `conventions/*.md` (detail, lazy) |
| How do I run a release / CI?               | `RELEASE.md`                                                         |
| How do I measure performance?              | `performance-baseline.md`                                            |
| Tailwind v4 migration details              | `tailwind-v4-migration.md`                                           |
| Benchmark vault fixtures                   | `vault-fixtures/README.md`                                           |
| Planning map — WASM plugin system          | `wayfinder/plugin-system-map.md` (tickets in `wayfinder/tickets/`)   |
| Plugin-system research                     | `research/plugin-systems/`                                           |
| How do I extract & match Obsidian styles?  | `obsidian-ui-alignment.md`                                           |
| Agent skills docs (issues, triage, domain) | `agents/`                                                            |

Rule of thumb: one screen of index, then lazy-load the detail. If you are
reading a full ADR to answer "why", you probably wanted `adr/README.md` first.
