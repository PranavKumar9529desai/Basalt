# ADR-0138: Decouple Folder View from Bases

**Decision (TL;DR):** Folder browsing leaves the Bases stack entirely. A peer Rust crate (`basalt-folder-view`) and a dedicated frontend feature (`features/folder-view`, view type `"folder"`) own the `folder view` surface: `folder://` always opens a `folder leaf`, a `.base` file always opens the `base leaf`, and per-folder state persists machine-local in `WorkspaceDb` (`folder_view_state`) — never as vault `.base` files.

**Date:** 2026-12-13
**Status:** Accepted

## Context

ADR-0121 persisted `folder base` customizations in `WorkspaceDb` while keeping `basalt-bases` as the query and rendering engine, ADR-0124 reused `basalt-bases`/`BasesView` with tab-scoped history and pointer-zone DnD, and ADR-0128 unified `folder://` into the `base leaf` surface defaulting to `cards` ("Card view"). The coupling (spec #439) costs more than it saves: folder browsing inherits Bases concepts it does not need — view configs, filters, a `manual` sort with read-time `.base` rewrites, and Table/Kanban layouts — while `<folder>.base` auto-adoption (FB mode) and `Export as .base` blur browsing a directory with authoring a `base file`. Base cards reaching for a rich `DocumentPreview` fallback likewise pull folder-preview concerns into the pure Obsidian-style card. Folder view and Bases share only the vault underneath them, so they are two surfaces with two owners.

## Decision

1. **Total UI and backend decoupling.** New peer crate `crates/basalt-folder-view` depends only on `basalt-vault` and `basalt-types` — zero dependency on `basalt-bases`. `basalt-vault` remains the single indexing, watching, and reconciliation engine; both surfaces consume it independently instead of folder view querying through Bases.
2. **Dedicated frontend feature and leaf.** New `apps/desktop/src/renderer/features/folder-view/` imports nothing from `features/bases/` and registers view type `"folder"` (the `folder leaf`). Rich previews come from `packages/views` (`DocumentPreview`, `previewRegistry`); Base `NoteCard` drops its `DocumentPreview` fallback and stays pure Obsidian Bases–style (`image` cover + `PropertyCell`).
3. **Machine-local persistence.** Per-folder state lives in the `WorkspaceDb` table `folder_view_state` as versioned typed `FolderViewState` (`version: 1`, `layout: "cards" | "list"`, `sort: name|modified|created|kind|manual` plus direction, `folders_first`, `manual_order`). Folder view never writes vault files. The legacy `folder_base_state` table is deleted with no migration layer (no-legacy-code rule); saved folder customizations reset to defaults on upgrade.
4. **No adoption, no export.** `<folder>.base` auto-adoption (FB mode) and `Export as .base` are removed completely. Opening a folder always opens `folder view`; opening a `.base` file always opens the `base leaf`.
5. **`manual order` is folder-view-only.** The `Manual` sort and read-time `manualOrder` `.base` file rewrites are removed from Bases. `manual order` — a per-folder entry sequence keyed by vault-relative path — belongs to `folder view` alone and is no longer shared with Bases or task row sources.
6. **Two layouts, one toolbar.** Folder view offers `cards` and `list` only (no Table/Kanban), behind a single compact `FolderToolbar`: shared leaf-history controls and breadcrumbs, search, Sort, Folders first, Cards/List, `+ New`, overflow. The leaf-history and path components live once in `@workspace/ui/components/leaf-header`, shared with the note leaf header; no item counter or vault-root crumb is rendered.
7. **Relationship to prior ADRs.** This supersedes ADR-0121 (`folder_view_state` replaces `folder_base_state`), amends ADR-0124 (tab-scoped folder history and pointer-zone DnD are retained in `features/folder-view`; the `basalt-bases`/`BasesView` reuse is retired), and supersedes ADR-0128's unified-surface clause (`.base` and `folder://` on one `base leaf`).

## Consequences

- `basalt-bases` returns to pure Obsidian `.base` semantics — `NoteCard` renders `image` cover + `PropertyCell` with no preview fallback — while `folder view` gains rich previews through the shared `packages/views` seam without importing Bases.
- Opening behavior is unambiguous: a folder path lands on the `folder leaf` and a `.base` path on the `base leaf`, with no mode detection, adoption prompt, or export path in between.
- Per-folder layout, sort, `folders_first`, and `manual_order` state is machine-local and resets when the legacy `folder_base_state` table is dropped; vault folders stay clean and Obsidian-compatible.
- Future folder-view work (previews, DnD refinements) evolves in `basalt-folder-view` / `features/folder-view` without touching the Bases query engine, layouts, or config patches.

## Alternatives considered

- **Keep the unified surface (ADR-0128 clause):** one `base leaf` serving `.base` files and `folder://` as a thin source adapter. Rejected: it perpetuates the Bases concepts folder browsing must shed and keeps FB adoption/export as permanent special cases.
- **Thin adapter inside `basalt-bases` (ADR-0124 reuse):** keep `run_folder_base` + `BasesView` and only swap the persistence table. Rejected: the crate dependency is the coupling; a new persistence table under the old engine changes little.
- **Keep `<folder>.base` adoption and `Export as .base`:** preserve Obsidian interop by materializing folder bases on demand. Rejected: silent vault writes were ADR-0121's original problem, and browse-vs-author ambiguity is exactly what decoupling removes.
