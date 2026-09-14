# ADR-050: Native Kanban Board — Obsidian kanban-plugin Format Compatibility with a Rust Core

**Decision (TL;DR):** Native kanban: obsidian-kanban format compat with a Rust core (`basalt-kanban`)

**Status:** Accepted (2026-09-12)
**Date:** 2026-09-12
**Extends:** ADR-018 (Registry-Driven Workbench — leaf registry), ADR-047 (Native Drawing — marker-authoritative leaf routing), ADR-007 (TypeScript vs Rust Responsibility Split), ADR-048 (Native Task Management — task model, `tasks:board-view` deferred)
**Clarifies:** ADR-048 §8 — the task board is implemented as a *format-compatible board note leaf* first; the cross-vault task dock remains deferred (§2.8 here).

---

## 1. Context & Motivation

Basalt is a replacement for Obsidian. Users migrating an existing vault arrive
with files authored by the **Obsidian Kanban plugin**
(community-plugin, ≈4.4k stars): notes whose frontmatter carries
`kanban-plugin: board` and whose body is a specialized board grammar. Today
Basalt renders those notes as plain markdown — the lanes show as `##` headings
and cards as `- [ ]` list items, readable but not *usable* as a board (no lane
semantics, no card moves, no drag-and-drop). Every migration is a small
friction: users either lose their boards or keep a second tool around.

Product bar: **a Basalt board must open, edit, and save the Obsidian Kanban
plugin file format round-trip (byte-identical), so a user can move between
Obsidian and Basalt freely with no data loss or reformatting — without
compromising Basalt's vault-scale performance posture (25k notes).**

### Compatibility and performance are orthogonal

The surface concern — "format compatibility will slow us down" — does not
hold, for three structural reasons:

1. **A board note is one small per-file markdown document.** Parsing it is
   `O(file size)` and costs microseconds. It is loaded on demand and is *not*
   part of the 25k-note cold scan path (ADR-042), so it never taxes boot,
   search, or indexing budgets.
2. **The parser runs in Rust, off the render thread** (§2.1, ADR-007), and the
   leaf UI is lazy-loaded (§2.4). Main-thread cost of opening a board is one
   IPC + one React mount.
3. **Write-back is whole-note and debounced** (§2.3), through the existing
   self-write contract, so the mutation path reuses tested machinery rather
   than inventing a new one.

### The format contract

A `kanban-plugin: board` note has a well-defined grammar (source: the plugin's
`src/parsers/`, verified against its docs):

```markdown
---
kanban-plugin: board        ← view-mode marker; may be `list` or `table`
cssclass: some-class        ← passthrough frontmatter
---

## To Do (5)                ← lane; `(5)` = WIP limit; may be followed by `**Complete**` marker
- [ ] Buy milk  @2026-01-07  #errand  ^abc123   ← block id appended to FIRST line of the card
- [/] multiline card        ← indented continuation lines
      second line
## In Progress
- [ ] Write ADR

***                          ← thematic break precedes archive

## Archive
- [ ] old card

%% kanban:settings
```json
{ "lane-width": 400, "show-checkboxes": true }
```
%%
```

Lossless round-trip requires: frontmatter passthrough (including the
`kanban-plugin` value verbatim); `##` → lane with `(n)` WIP parse; checkbox
list items → cards with `titleRaw` kept authoritative (dates `@`, times `@@`,
tags, `[[links]]`, inline `key::` fields stay in the raw text); block ids
preserved and appended to the *first* line of the card (the plugin's
`addBlockId` rule, `lines[0] +=`); the `***` +
`## Archive` section; and the trailing `%% kanban:settings` codeblock emitted
byte-identical.

---

## 2. Decision

### 2.1 New crate: `crates/basalt-kanban` — the board engine in Rust

A dedicated crate mirrors the house layout (`basalt-task`, `basalt-graph`,
`basalt-canvas`, `basalt-tables`). It is the board's "StateManager": parse the
board markdown into a typed model, and serialize the model back with round-trip
fidelity.

- `types.rs` — `KanbanBoard { frontmatter, lanes, archive, settings }`,
  `Lane { title, wip_limit, should_mark_complete, collapsed }`,
  `Card { check_char, title_raw, block_id, metadata }` (mirrors the plugin's
  `Board`/`Lane`/`ItemData`).
- `parse.rs` — line walker: frontmatter passthrough, `##` → lanes (incl.
  `(n)` WIP parse), checkbox items → cards, `***` + `## Archive` section
  detection, block-id capture, `%% kanban:settings` codeblock captured
  verbatim.
- `serialize.rs` — board → markdown emitting the canonical grammar above; new
  cards get generated `^blockid`s. `titleRaw` is the source of truth: the
  parsed metadata (dates/tags) is *display* data; serialization writes back the
  raw text unchanged. This is the plugin's own heredity and is what makes
  byte-identical round-trips possible.
- **Does not** reuse `basalt-parser`'s fused scan for lane structure — the
  fused `task_scan` extracts checkbox *lines* only and has no heading/lane
  concept. A dedicated parser owns structure; `task_scan` output is reused only
  for card fields (status, tags) where applicable (§2.6).

### 2.2 Marker-authoritative leaf routing

Follow ADR-047's drawing-leaf pattern: an ambiguous (plain `.md`) path is
decided by a frontmatter marker. Fold the existing `is_drawing_file` head-read
into a single IPC so opening any `.md` stays one round-trip:

- `resolve_note_kind(path) -> "drawing" | "kanban" | "markdown"` replaces
  `resolveLeafType`'s second check in `apps/tauri/src/shared/leafType.ts`.
- `leafRegistry.register({ type: "kanban", component: lazy(KanbanLeaf) })` in
  `app-shell/registrations.ts`. The kanban leaf registers **no extensions** —
  routing to it is marker-only, so a board renamed to `carfleet.md` still
  opens as a board (drawing's exact guarantee).

### 2.3 IPC & write contract

New Tauri commands in `src-tauri/src/commands/kanban.rs` (registered in
`commands/mod.rs`, `lib.rs`):

- `read_kanban { path } -> KanbanBoard` — read file, Rust-parse, return the
  model. Single file read, spawned off the UI thread.
- `save_kanban { path, model }` — serialize → **standard write contract**
  (`register_self_writes` → `fs::write` → `vault.add_document` →
  `index_upsert`), so observers (search, `task_scan` task index, backlinks)
  refresh exactly as they do for editor writes. `index_upsert` re-runs
  `task_scan` on the file, keeping board-card status changes visible to
  ` ```tasks ```` ` queries and any future dock.
- `create_untitled_kanban { path? }` — shell board with `To Do (0)`,
  `In Progress (0)`, `Done (0)` lanes (Obsidian default).

### 2.4 Frontend leaf: `features/kanban/`

A **new feature directory** (not the shared `tasks` feature — the board-note
leaf is a distinct document surface; the cross-vault dock, when built, will
live under `features/tasks` per ADR-048 §8):

- `KanbanLeaf.tsx` (`LeafProps`), `components/{Board,Lane,Card,ColumnHeader,
  AddCardInput,CardMenu,ArchivePanel}`.
- Load via `read_kanban` on mount; autosave with a **450 ms debounce + flush on
  unmount** — the `useCanvasPersistence` pattern (ADR-035).
- Card footer reuses existing task rendering primitives for status, tags,
  dates (from `TaskData`, where the fused scan produced it — §2.6).
- `kanban:create-board`, `kanban:open-as-markdown` palette commands
  (`commands.json` + icons via the existing `ICONS` map).
- Boilerplate consistent with house rules: named exports, no cross-feature
  imports, `--sat-*` tokens, virtualized lanes (`@tanstack/react-virtual`).

### 2.5 Drag-and-drop: spike-gated `@dnd-kit`

The repo's HTML5 drag is barred by WebKitGTK's `dragstart` bug, but that
disqualifies only HTML5 drag — `@dnd-kit`'s `PointerSensor` runs on the same
Pointer Events the existing hand-rolled sessions (`shared/fileDnd/useFileDrag`,
`features/tabs/useTabDnD`) already use. Decision procedure:

1. **Phase 0 spike (30 min):** a throwaway `@dnd-kit/core` + `@dnd-kit/sortable`
   pointer-sensor drag inside the real `bun run dev` WebKitGTK window, covering
   `pointerdown` → move → drop with `touch-action` handling.
2. **Gate:** pointer capture behaves (no scroll-jump, no mid-drag drop loss) →
   adopt `@dnd-kit` (core + sortable + utilities, lazy-imported so it loads
   only when a board opens — never in the typing/search hot path). Otherwise →
   fall back to a `features/kanban/lib/dnd.ts` port of the `useFileDrag`
   session with a lane/index collision layer.
3. **Either way, the mutation layer is DnD-agnostic** (§2.3 `save_kanban`):
   DnD animates the canvas; it never touches file writes, so the spike is a
   contained experiment, and both paths share the identical save pipeline.
4. `@dnd-kit` also buys card-sort-in-lane, cross-lane move, lane reorder,
   drop-indicator, drag overlay, and the keyboard sensor — the exact UX the
   Obsidian plugin has, from the same library it uses.

### 2.6 Card ↔ task interoperability

Board cards are standard `- [ ]` checkbox lines in a `.md` file, so **today's
fused `task_scan` already indexes them into `FileMetadata.tasks`** — board
cards will show up in ` ```tasks ```` ` queries with correct **status** and
**tags**, matching Obsidian behavior where board cards participate in Tasks
searches.

Known gap, decided explicitly: the kanban-plugin encodes dates as
`@2026-01-07` / `@@14:30` (its `date-trigger`/`time-trigger`), whereas
Basalt's task signifier parser recognizes **emoji** dates (`📅`, `⏳`, `🛫`).
The fused scanner therefore does **not** extract `@`-dates as task metadata.
V1 decision: dates render in the board leaf from `titleRaw` (we own the
parser), and inside ` ```tasks ```` ` results they appear only as part of the
description text. Extending the vault-wide signifier parser to also accept
`@MM-DD` is a deliberate non-goal for v1 — it would change parsing semantics
for every `.md` file in the workspace, a risk not justified for card display.

### 2.7 Fidelity, unknown content, and settings policy

- **Settings codeblock** (`%% kanban:settings`): captured and emitted
  byte-identical; **read-only in v1** (no per-board settings editing). Board
  settings authored in Obsidian keep working in Basalt output; Basalt doesn't
  mutate them.
- **`kanban-plugin` marker value** is preserved verbatim (`board`/`list`/
  `table`). We do not silently rewrite `list`/`table` boards to `board`; the
  board leaf renders the canonical board layout regardless, but the written
  marker matches the original.
- **Unknown body content** (stray prose, code blocks, comments between lanes):
  benign nodes are preserved verbatim in their original positions; a board that
  cannot be parsed structurally with confidence **fails soft** — `resolve_note_kind`
  returns `markdown` and the user edits it as a note (no data loss, no corrupt
  writes). Mirrors Excalidraw's `parse-error → raw markdown` escape hatch.
- **Multiline cards**: `^blockid` is written back on the **first line** of the
  card (the plugin's `addBlockId` rule, `lines[0] +=`), or block links break.

### 2.8 Scope: v1 vs deferred

**In v1** — format-compatible board **leaf**: open/edit/save `kanban-plugin`
boards natively, DnD, add/edit/archive cards, create-board, commands, settings
section (append/prepend, lane width, hide dates/tags), WIP counter display,
archive panel, round-trip fixture suite.

**Deferred (explicitly)** —
- The **cross-vault task dock** (ADR-048 §8, "columns = statuses over the whole
  workspace") and its `board_snapshot` batched IPC. This is the true
  "Rust acceleration (batched IPC)" vehicle; the leaf delivers *per-file*
  batched IPC (`read_kanban`) but does **not** subsume the vault-level
  acceleration workstream. When built, it consumes the same `Board`/`Lane`/
  `Card` UI and DnD layer via a `BoardQuerySource` behind the same data-source
  seam as the leaf's file source.
- Per-board settings editing, `@date` task-metadata parsing, WIP **drop
  rejection** (v1 is counter-only), board-level undo.

---

## 3. Consequences

**Compatibility.** A user can open an Obsidian-authored board, move cards around
in Basalt, save, and reopen it in Obsidian byte-identical (modulo generated
`^blockid`s on new cards). The round-trip fixture suite (§5) makes this
machine-checked rather than aspirational.

**Performance.** Board open = one file read + one Rust parse + one React mount
(virtualized) — no main-thread markdown parsing, no impact on the 25k cold
path. DnD and `@dnd-kit` never touch the save pipeline.

**Architecture.** The board is a *document surface* (leaf), consistent with
Excalidraw/canvas/drawing; it is not shell surgery. Card lines stay first-class
vault tasks, so board status changes stay consistent with the task index and
` ```tasks ```` ` queries — the single-source-of-truth property that
differentiates this engine from the plugin's (cards exist only on their board,
and every board edit rewrites its whole note).

### Risks & mitigations

| Risk | Mitigation |
| --- | --- |
| `@dnd-kit` pointer capture misbehaves on WebKitGTK | Phase 0 spike gate; documented hand-rolled fallback (§2.5); DnD-agnostic save layer |
| Concurrent markdown tab + board leaf on the same note clobber edits | Board save goes through the self-write contract; reconcile wiring for the same-note-two-surfaces case is added in Phase 6 of implementation |
| Round-trip fidelity regressions on real-world boards | Byte-identical fixture suite over ≥10 real boards; build first as the crate's test gate |
| Board cards pollute task queries unexpectedly | Matches Obsidian semantics (board cards do appear in Tasks searches); documented as intended interop |
| `@date` metadata loss in task queries | Accepted v1 limitation, recorded (§2.6); display-accurate in the board |
| Autosave crash window (~450 ms) | Same accepted window as canvas; flush on unmount + on blur closes it in practice |

---

## 4. Alternatives Considered

- **Query-only dock (ADR-048 §8 as originally scoped).** No format
  compatibility → `kanban-plugin` notes render as raw markdown, sustaining the
  very Obsidian-shuffling friction this ADR exists to remove. Rejected as the
  primary deliverable; retained as the deferred §2.8 follow-on.
- **Port the plugin's format into `features/tasks`.** The board-note leaf is a
  distinct document surface from the task panel's cross-vault aggregation;
  co-locating them couples two unrelated lifecycles. Rejected — separate
  `features/kanban/`, shared UI/DnD primitives instead.
- **TypeScript-only parse/serialize.** Faster to iterate, but main-thread
  markdown parsing violates ADR-007 and abandons the byte-fidelity discipline
  that a Rust serializer gives for free. Rejected.
- **Reproduce dnd-kit by hand.** Correct but a large bespoke surface (sorting,
  collision, keyboard, overlay, auto-scroll) re-implemented for one leaf; the
  spike-gated dependency is cheaper and matches the plugin's own drag feel.

---

## 5. Phases & Gates

1. **Phase 0 — DnD spike gate** (throwaway webkit pointer-sensor drag).
2. **Phase 1 — `crates/basalt-kanban`** — parse/serialize/schema + unit tests +
   byte-identical round-trip fixture suite (≥10 real Obsidian boards; the
   `features/drawing` 13-fixture harness precedent).
   Gate: `cargo test --workspace` clean; every fixture round-trips
   byte-identical.
3. **Phase 2 — Routing + IPC** — `resolve_note_kind`, `commands/kanban.rs`,
   `create_untitled_kanban`.
   Gate: opening a board note routes to the kanban leaf; header/read costs one
   file read.
4. **Phase 3 — `features/kanban/` leaf** — Board/Lane/Card UI, autosave,
   add/edit/archive, commands.
   Gate: an Obsidian vault `.md` board opens and lays out as lanes; save
   round-trips unchanged; `bun run lint && bunx tsc --noEmit` clean.
5. **Phase 4 — DnD** — per spike outcome (dnd-kit or hand-rolled).
   Gate: card sort, cross-lane move, lane reorder, drop indicator, keyboard;
   save path unchanged.
6. **Phase 5 — Settings + polish** — settings section, WIP counter, archive
   panel, edge-fidelity fixes.
7. **Phase 6 — Verification** — vitest, `cargo test --workspace`, fixture
   suite, **import-a-real-board unchanged test**, concurrent-tab reconcile
   wiring, browser-repro-harness geometry checks for DnD scroll/placeholder.
   Gate: board open ≤ 20 ms (one file read + Rust parse); no disproportionate
   cost at 25k-adjacent vaults.

---

## 6. References

- ADR-018 — Registry-Driven Workbench (`leafRegistry`, `viewRegistry`)
- ADR-047 — Native Drawing (marker-authoritative routing precedent, `.excalidraw.md`)
- ADR-048 §8 — Task Board dock (deferred cross-vault surface + `tasks:board-view`)
- ADR-007 — TypeScript vs Rust responsibility split
- ADR-035 — Infinite Canvas (`useCanvasPersistence` autosave pattern)
- ADR-041/042 — fused scanner / parallel indexing + binary cache (`task_scan`)
- Obsidian Kanban plugin docs: `publish.obsidian.md/kanban` · `github.com/obsidian-community/obsidian-kanban`