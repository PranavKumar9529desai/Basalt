# Wayfinder Map: Native Obsidian Top-10 Plugin Parity

> Canonical planning artifact for achieving real native parity with Obsidian's top community plugins.
> Tickets live in `tickets/`.
> Frontier query: open tickets (`status: open`) with no unresolved `Blocked by` entries, in ticket order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

---

## Destination

Deliver true native parity for the top high-demand Obsidian community plugins currently lacking full implementation in Basalt, eliminating third-party security vulnerabilities and preserving sub-16ms typing latency while ensuring 100% vault portability.

### The 6 Core Parity Epics:
1. **Advanced Tables** (`tgrosinger/advanced-tables-obsidian`, 3.27M downloads): Spreadsheet formulas (`<!-- TBLFM: ... -->`), column reordering (left/right), column sorting (numeric/natural), and RFC 4180 CSV export.
2. **Periodic Notes** (`liamcain/obsidian-periodic-notes`, 777K downloads): Full 5-periodicity hierarchy (Daily, Weekly, Monthly, Quarterly, Yearly), periodic template variables, chronological adjacent-note jump, and calendar week-number gutter.
3. **Tasks Recurrence & Dependencies** (`obsidian-tasks-group/obsidian-tasks`, 4.39M downloads): Automatic recurring task cloning on checkbox completion, plus DAG dependency resolution (`is blocked` / `is blocking`).
4. **Dataview Inline Fields & Calendar Queries** (`blacksmithgu/obsidian-dataview`, 5.12M downloads): Streaming zero-AST scanner for inline `Key:: Value` and `[Key:: Value]` fields, metadata index ingestion, and `CALENDAR` query type support.
5. **Omnisearch Document Text Extraction** (`scambier/obsidian-omnisearch`, 1.99M downloads): Fast native text extraction from embedded PDFs and markdown attachments for BM25 indexing in Tantivy.
6. **Excalidraw Dual-Format & Note Transclusion** (`zsviczian/obsidian-excalidraw-plugin`, 8.46M downloads): Bidirectional `.excalidraw.md` frontmatter/codeblock synchronization and live markdown note transclusion frames.

---

## Context & Architectural Invariants

- **Zero Slop / Clean File Architecture**: Do not bloat existing files. New capabilities must live in isolated, single-responsibility files and sub-packages (e.g., `packages/editor/src/tables/`, `features/templates/periodic/`, `crates/basalt-task/src/recurrence.rs`).
- **Performance Invariant**: Sub-16ms typing latency (ADR-033). All CodeMirror 6 extensions run within the frame budget. Heavy parsing and disk mutations execute asynchronously or in the Rust backend.
- **Cross-Platform & Windows Parity**: All path handling must use dunce-backed canonicalization and forward-slash virtual paths. No uncached synchronous filesystem loops on the UI thread.
- **Theme Integrity**: Strict `--sat-*` theme tokens; shadcn/Radix primitives in `packages/ui/`.

---

## Tickets

| # | Title | GitHub Issue | Type | Blocked by | Status |
|---|---|---|---|---|---|
| T1 | Advanced Tables: Spreadsheet Formulas, Column Reordering, Sorting & CSV Export | [#32](https://github.com/PranavKumar9529desai/Basalt/issues/32) | task | — | closed |
| T2 | Periodic Notes: 5-Period Cadence, Week-Gutter Trigger & Chronological Traversal | [#33](https://github.com/PranavKumar9529desai/Basalt/issues/33) | task | — | open |
| T3 | Tasks: Recurrence Auto-Cloning on Completion | T3 | Tasks: Recurrence Auto-Cloning on Completion & DAG Dependency Resolution | [#34](https://github.com/PranavKumar9529desai/Basalt/issues/34) | task | — | open DAG Dependency Resolution | [#34](https://github.com/PranavKumar9529desai/Basalt/issues/34) | task | — | closed |
| T4 | Dataview: Inline Metadata Fields (`Key:: Value`) & Calendar Query Support | [#35](https://github.com/PranavKumar9529desai/Basalt/issues/35) | task | — | open |
| T5 | Omnisearch: Embedded PDF & Document Text Indexing in Tantivy | [#36](https://github.com/PranavKumar9529desai/Basalt/issues/36) | task | — | open |
| T6 | Excalidraw: `.excalidraw.md` Dual Format & Note Transclusion Frames | [#37](https://github.com/PranavKumar9529desai/Basalt/issues/37) | task | — | open |

Map issue: [#31](https://github.com/PranavKumar9529desai/Basalt/issues/31) (`wayfinder:map`). Local `tickets/*.md` mirror the issue bodies; the GitHub issue is canonical once work starts.

---

## Decisions So Far

- (2026-10-12, planning) Verified live codebase reality: `crates/basalt-tables` is the DQL Dataview engine, NOT the markdown table editor; `features/templates` implements Obsidian core Templates, not Templater or Periodic Notes.
- (2026-10-12, planning) Established clean modular file structure invariant: all new features must be separated into dedicated submodules rather than appending code to existing monolithic files.
- (2026-10-12, resolved) T1 Advanced Tables closed: c6f5f3ff + e44ce6e8 on feat/obsidian-parity. moveColumn, sortRowsByColumn, tableToCsv, evaluateTableFormulas implemented in packages/editor/src/tables/. 22 palette commands, 20 unit tests, full review loop remediated.
- (2026-10-13, resolved) T3 Tasks Recurrence closed: b9ab8b37 on feat/obsidian-parity. recurrence engine (parse + next_occurrence), toggle hook auto-spawns next Todo, DAG is_blocked/is_blocking filters wired in basalt-tables, 6 unit + integration tests.
