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

| # | Title | GitHub Issue | Type | Blocked by | Status | Worktree / Owner |
|---|---|---|---|---|---|---|
| T1 | Advanced Tables: Spreadsheet Formulas, Column Reordering, Sorting & CSV Export | [#32](https://github.com/PranavKumar9529desai/Basalt/issues/32) | task | — | closed | `Basalt-wt3` (`feat/obsidian-parity`, commits `c6f5f3ff`, `e44ce6e8`) — **DONE, DO NOT TOUCH** |
| T2 | Periodic Notes: 5-Period Cadence, Week-Gutter Trigger & Chronological Traversal | [#33](https://github.com/PranavKumar9529desai/Basalt/issues/33) | task | — | closed | `Basalt-wt4` (`feat/obsidian-parity-periodic`, commits `eee834ee`, `d5146954`) — **DONE** |
| T3 | Tasks: Recurrence Auto-Cloning on Completion & DAG Dependency Resolution | [#34](https://github.com/PranavKumar9529desai/Basalt/issues/34) | task | — | closed | `Basalt-wt3` (`feat/obsidian-parity`, commit `b9ab8b37`) — **DONE, DO NOT TOUCH** |
| T4 | Dataview: Inline Metadata Fields (`Key:: Value`) & Calendar Query Support | [#35](https://github.com/PranavKumar9529desai/Basalt/issues/35) | task | — | closed | `Basalt-wt4` (`feat/obsidian-parity-periodic`) — **DONE** |
| T5 | Omnisearch: Embedded PDF & Document Text Indexing in Tantivy | [#36](https://github.com/PranavKumar9529desai/Basalt/issues/36) | task | — | closed | `Basalt-wt4` (`feat/obsidian-parity-periodic`) — **DONE** |
| T6 | Excalidraw: `.excalidraw.md` Dual Format & Note Transclusion Frames | [#37](https://github.com/PranavKumar9529desai/Basalt/issues/37) | task | — | closed | `Basalt-wt3` (`feat/obsidian-parity`, commit `166e2128`) — **DONE, DO NOT TOUCH** |

Map issue: [#31](https://github.com/PranavKumar9529desai/Basalt/issues/31) (`wayfinder:map`). Local `tickets/*.md` mirror the issue bodies; the GitHub issue is canonical once work starts.

---

## Decisions So Far

- (2026-10-12, planning) Verified live codebase reality: `crates/basalt-tables` is the DQL Dataview engine, NOT the markdown table editor; `features/templates` implements Obsidian core Templates, not Templater or Periodic Notes.
- (2026-10-12, planning) Established clean modular file structure invariant: all new features must be separated into dedicated submodules rather than appending code to existing monolithic files.
- (2026-10-12, resolved in `Basalt-wt3`) T1 Advanced Tables (#32) closed: `c6f5f3ff` + `e44ce6e8` on `feat/obsidian-parity`. `moveColumn`, `sortRowsByColumn`, `tableToCsv`, `evaluateTableFormulas` implemented in `packages/editor/src/tables/`.
- (2026-10-12, resolved in `Basalt-wt4`) T2 Periodic Notes (#33) closed: `eee834ee` + `d5146954` on `feat/obsidian-parity-periodic`. 5-period cadence, `expandPeriodicTemplate`, `stepDate`, `usePeriodicNotes`, week-number gutter in `CalendarView.tsx`.
- (2026-10-13, resolved in `Basalt-wt3`) T3 Tasks Recurrence (#34) closed: `b9ab8b37` on `feat/obsidian-parity`. Recurrence engine (`parse_recurrence_rule` + `calculate_next_occurrence`), `toggle_task_blocking` auto-cloning, and DAG `is_blocked`/`is_blocking` filters in `basalt-tables`.
- (2026-10-13, resolved in `Basalt-wt4`) T4 Dataview Inline Fields (#35) and T5 Omnisearch PDF/Office Document Indexing (#36) closed on `feat/obsidian-parity-periodic`: `scan_inline_fields` in `basalt-parser`, `merge_inline_fields` + `file.day` + `CALENDAR` day-bucketing in `basalt-tables`, pure-Rust PDF (`pdf-extract`) + Office/ODF (`flate2` ZIP+XML) extraction in `basalt-doc-text`, `prepare_note_batch` & `watcher.rs` integration, and `PDF`/`DOC` search badges.
- (2026-10-13, resolved in `Basalt-wt3`) T6 Excalidraw Note Transclusion Frames (#37) closed: `166e2128` on `feat/obsidian-parity`. Verified `.excalidraw.md` shell round-trip already implemented in `crates/basalt-drawing/src/obsidian/serialize.rs`; added `apps/desktop/src/renderer/features/drawing/transclusion/` (`types.ts`, `loader.ts`, `FrameNode.tsx`, `transclusion.test.tsx`), `ExcalidrawWrapper.tsx` overlay, and `lib/export.ts` rasterization.
