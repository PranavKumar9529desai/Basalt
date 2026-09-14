# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/018) auto-load; this file
> only tracks the active workstream. Delete/rewrite freely — it's a scratchpad
> with authority only over "what are we doing right now".

---

## Completed: Deep refactor — naming, structure, vocabulary, crate discipline

**Shipped (2026-09-14) in working tree → commit `refactor: deep refactor…` (v0.1.1).**
Tag `v0.1.0-pre-refactor` / `v0.1.0` predate the refactor; this commit + `v0.1.1`
tag cover rounds 1–2 (TS structure + crates phase 1). All gates green at tag
time: `bun run lint`, `bunx tsc --noEmit`, `bun run vitest` (965 tests),
`cargo test --workspace`.

Highlights (what a future agent should know):

1. **Vocabulary (machine-checked now)** — `oxlint-plugins/basalt-architecture.mjs`
   gained `basalt/no-sidebar-vocabulary` + `basalt/no-strip-vocabulary`
   (CONVENTIONS §1.6). Exemptions: `rightSidebarOpen`/`leftSidebarOpen` (legacy
   persisted Tier-3 keys, still migrated by `useTabPersistence`); tabler
   `IconLayoutSidebar*` icons (third-party); the plugin file itself. `Panel`
   nouns were renamed too: `SettingsPanel→SettingsContent` (both settings +
   kanban copies), `ArchivePanel→KanbanArchive`, `SidebarPanel→DockPanel`
   (canonical compound — stays).
2. **Structure rounds 1–2** — `shared/` ↔ `app-shell/` rebalances (tti → app-shell;
   mediaServer stays in shared by decision), `shared/` barrel rewritten,
   `packages/ui/components/sidebar/ → dock/`, `packages/views/src/leaf.tsx`
   split into leaf-types/services/registry, `resolveLeafType`, `LeafHeader`,
   `usePreviewDeps`, `DockGroup`/`DockTab` extracted from SideDock, feature
   folder lowercasing (`use-graph-engine`, `create-task-modal`, `preview/`,
   `lib/dnd`, `lib/preview`, `lib/controller/`, …), View-suffix renames
   (BacklinksView, TagsView, CalendarView, PreviewView, FileExplorerView),
   `activeEditor` retained per user preference.
3. **packages/editor** — facets.ts extracted, editor-groups.ts split,
   value-utils/paste-utils splits, notifyEditorOfSizeChange,
   findActiveMarkdownEditor, `active-view → active-editor` subpath.
4. **Crates phase 1** — `is_drawing_path` + `status_from_symbol` re-exports at
   crate roots; duplicate `atomic_write_file` deleted (canonical:
   `basalt_drawing::atomic_write_file`; `core/fs.rs` gone); `basalt-tables`
   pub discipline (`mod expr`/`mod page_row`, test switched to
   `basalt_types::compare_typed`); **document→note rename** across crates +
   apps (`is_note_path`, `Vault::add_note/remove_note`, `NoteGraph::add_note/
   remove_note`). Tantivy keeps its own `add_document/remove_document` —
   lucene *document* semantics, deliberate.
5. **Dead code** — `tabCommands` wired into shared barrel (11 commands were
   never registered; now `shared/commands/workspaceCommands.ts`), obsolete
   `graph_renderer.ts` re-export, `TabListFrame.tsx`, `useDockDnd.ts`
   duplicate, `drawing/obsidian/mod.rs` dead test re-export removed.

## Deferred — Phase 2 crates (next session)

- `files.rs open_file/save_file → open_note/save_note` — Tauri IPC surface
  (Rust fns + command names + TS invoke strings); needs user variance call:
  multi-file variants serve canvases/drawings too, not just notes.
- Drop `TaskSignifiers` wire mirror — `#[derive(Serialize)]` on
  `basalt_task::Signifiers` and use the real type in the IPC struct.
- `DqlError::Task` variant (task query errors currently wrap as
  `Runtime(String)`).
- Consolidate `path_utils`; move graph snapshot into `basalt-graph`;
  unify fused indexing with `basalt-vault` indexer; rebuild asset rewrite on
  `link_rewrite` primitive.
