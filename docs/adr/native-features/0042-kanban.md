# Kanban

> **Amended (Stage 4, [ADR-0150](../foundations/0150-feature-runtime-and-package-purity.md), [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md)):**
> kanban is a native imperative `BasaltView`
> (`features/kanban/components/kanbanNative.ts`, DOM under `components/native/`)
> registered as a `ViewDescriptor` on the canonical `ViewRegistry`
> (`app.views` in `app-shell/registrations.ts`, with `LEAF_EXTENSIONS.kanban`);
> there is no React mount or legacy `viewRegistry`. Drag-and-drop is the
> imperative pointer controller in `features/kanban/hooks/kanbanDnd.ts` over the
> pure `lib/dnd.ts` model, not `@dnd-kit` (removed workspace-wide). Document
> leases/dirty/CAS/flush run through `DocumentAuthority`; the Rust format engine,
> byte-fidelity, and card/task interop below stand.

- Status: accepted

Basalt opens, edits and saves Obsidian Kanban-plugin board notes natively, byte-identically round-tripping the `kanban-plugin: board` markdown format so users move between Obsidian and Basalt with no data loss or reformatting. A board is one small per-file markdown document — loaded on demand, never on the 25k cold scan path; open cost is one file read + one Rust parse + one React mount. Write-back is whole-note and debounced through the existing self-write contract.

## Format contract and Rust engine (§2.1)
Frontmatter is passed through verbatim (including the `kanban-plugin` value, which may be `board`/`list`/`table` and is never silently rewritten). `##` headings are lanes with optional `(n)` WIP limit and optional `**Complete**` marker; checkbox list items are cards; `***` precedes `## Archive`; a trailing `%% kanban:settings` fenced JSON block is emitted byte-identical. Dates (`@YYYY-MM-DD`), times (`@@HH:MM`), tags, `[[links]]` and inline `key::` fields stay in `titleRaw` — **raw text is authoritative**; parsed metadata is display-only. `^blockid` is appended to the **first** line of a card (`lines[0] +=`, the plugin's `addBlockId` rule) or block links break. New cards get generated block ids.

`crates/basalt-kanban` owns the typed model (`KanbanBoard { frontmatter, lanes, archive, settings }`, `Lane { title, wip_limit, should_mark_complete, collapsed }`, `Card { check_char, title_raw, block_id, metadata }`), the line-walking parser, the fidelity serializer and the round-trip fixture suite (≥10 real boards, byte-identical gate). It does **not** reuse `basalt-parser`'s fused scan for lane structure (that scan sees checkbox lines only, no headings); `task_scan` output is reused only for card status/tags (§2.6).

## Routing, IPC and frontend (Phase 2)
Marker-authoritative leaf routing: a single host `resolve_note_kind(path) -> "drawing" | "kanban" | "markdown"` folds the drawing head-read into one IPC, so a board renamed to `carfleet.md` still opens as a board (drawing's exact guarantee). The kanban leaf registers in `viewRegistry` with type `kanban` and **no extensions** — routing is marker-only. `read_kanban` reads + Rust-parses off the UI thread. `save_kanban` serializes through the standard write contract (`register_self_writes` → write → `vault.add_document` → `index_upsert`), so search, backlinks and the task index refresh as for editor writes; `index_upsert` re-runs `task_scan` so card status changes stay visible to ` ```tasks ``` ` queries. `create_untitled_kanban` emits the Obsidian-default shell (three empty lanes, §2.3).

The board lives in `features/kanban/` (a distinct document surface, not the shared `tasks` feature): lazy leaf, mount-load via `read_kanban`, autosave on a 450 ms debounce with flush on unmount (§2.4), virtualized lanes, `--sat-*` tokens, named exports, no cross-feature imports. `kanban:create-board` and `kanban:open-as-markdown` are palette commands. Card footers reuse existing task rendering primitives for status, tags and dates.

## Drag and drop (§2.5)
HTML5 drag is barred by the webview `dragstart` bug; `@dnd-kit`'s `PointerSensor` uses the same Pointer Events as the existing hand-rolled drag sessions and is the preferred path. A Phase 0 spike inside the real desktop window gates adoption: pointer capture must behave (no scroll-jump, no mid-drag drop loss). If it fails, fall back to a `features/kanban/lib/dnd.ts` port of the `useFileDrag` session with a lane/index collision layer. `@dnd-kit` is lazy-loaded only when a board opens. **The mutation layer is DnD-agnostic** — DnD animates the canvas and never touches file writes; both paths share the identical `save_kanban` pipeline. Required gestures: card sort in lane, cross-lane move, lane reorder, drop indicator, drag overlay, keyboard sensor.

## Card ↔ task interop (§2.6)
Cards are standard `- [ ]` lines, so the fused `task_scan` already indexes them into `FileMetadata.tasks` with correct status and tags, matching Obsidian's behavior where board cards appear in Tasks searches. The kanban-plugin encodes dates as `@YYYY-MM-DD`/`@@HH:MM`; Basalt's task parser recognizes emoji dates only. The scanner therefore does not extract `@`-dates, and extending the vault-wide signifier parser to accept `@MM-DD` is a v1 non-goal (it would change parsing for every note). Dates render in the board from `titleRaw`; in ` ```tasks ``` ` results they appear only as part of the description text.

## Fidelity, settings, scope (§2.7, §2.8)
The `%% kanban:settings` block is emitted byte-identical and read-only in v1 — per-board settings editing is deferred. Unknown but benign body content is preserved verbatim in position; a board that cannot be parsed structurally with confidence **fails soft**: `resolve_note_kind` returns `markdown`, no corrupt writes, no data loss (Excalidraw's parse-error escape hatch). In v1: format-compatible leaf, DnD, add/edit/archive cards, create-board, commands, settings section (append/prepend, lane width, hide dates/tags), WIP counter display, archive panel, byte-identical fixture suite (§2 verification: every fixture board must round-trip). Deferred: the cross-vault task dock and its `board_snapshot` batched IPC (when built it consumes the same `Board`/`Lane`/`Card` UI behind a `BoardQuerySource` seam), per-board settings editing, `@date` task-metadata parsing, WIP drop rejection (v1 is counter-only), and board-level undo.

**Rejected — do not reintroduce:** query-only dock as the primary deliverable (leaves `kanban-plugin` notes as raw markdown); porting the format into `features/tasks` (couples a document surface to cross-vault aggregation); TypeScript-only parse/serialize (main-thread parsing and no byte-fidelity discipline); hand-rolling dnd-kit. Concurrent markdown-tab + board-leaf edits reconcile through the self-write contract; the accepted ~450 ms autosave window is closed by flush on unmount and blur. Board cards appearing in task queries is intended Obsidian-compatible interop; `@date` metadata loss in task results is an accepted v1 limitation.
