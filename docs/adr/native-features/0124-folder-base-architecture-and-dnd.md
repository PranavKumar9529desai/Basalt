# ADR-0124: Folder Base Query Reuse and Zone-Based Pointer DnD

**Decision (TL;DR):** Virtual `folder://` views reuse `basalt-bases` and `BasesView` instead of a parallel file-grid module, navigate subfolders in-place with tab-scoped history, and drive card/list drag-and-drop through a pointer geometry state machine separating center-zone folder moves from edge/gap manual reordering.

**Date:** 2026-12-04
**Status:** Accepted (amended by ADR-0138)

**Amended:** ADR-0138 retains the tab-scoped folder history and pointer-zone DnD decisions below in `features/folder-view`, but retires the `basalt-bases`/`BasesView` reuse and `<folder>.base` adoption; see [ADR-0138](0138-folder-view-decoupling.md).

## Context

Opening a folder (`folder://`) in Basalt behaves like a Finder/Explorer-grade base over a directory's immediate files and subfolders while preserving Obsidian Bases filtering, sorting, and views (`Cards`, `List`, `Table`). Two architectural seams needed explicit rules beyond `WorkspaceDb` persistence (ADR-0121):

1. Whether `folder://` should own its own Zustand grid store, command handlers, and tab history model or execute inside `basalt-bases` / `BasesView`.
2. How drag-and-drop should distinguish **move into subfolder** from **reorder into `manual` order** inside the same view—across both 2D `Cards` grids and 1D `List` rows—when dragging across folders, switching out of sorted modes (`folders_first` + `file.name`), or moving multi-selected sets.

## Decision

1. **`basalt-bases` + `BasesView` as the single owner.** Virtual folders (`isFolderUri(tab.path)`) query `run_folder_base` using `<folderName>.base` when present or `DEFAULT_FOLDER_BASE` + `WorkspaceDb` overrides when virtual. Plain clicks on subfolders update the current tab (`mode: "current"`, `sourceTabId`), keeping `FolderToolbar` Back/Forward state bound strictly to `ViewProps.tab.history` rather than the global focused pane.
2. **Pointer-driven zone DnD (`useGridCardDrag` + `gridDrag`) over HTML5 DnD.** At pointer-down, slots are snapshotted (compensating for active FLIP transforms). Hovering the center zone (`50%` inset both axes on `Cards`; `50%` vertical band on `List` rows) of a folder card selects `move_paths` (`destination_rel_path`) and resets `liveOrder` to `startOrder` so the grid stays visually settled while a `"Move into folder"` cue appears; hovering outer edges, gaps, or non-folder items previews slot displacement via FLIP and on drop automatically transitions the folder's active sort to `manual` (interleaving folders and notes without mutating `folders_first`). Descendant/self-drop cycles are rejected in both TS (`canMovePathIntoFolder`) and Rust (`move_paths`).

The rejected alternatives were a separate folder-explorer React tree (duplicating sorting, filtering, selection, and `.base` export) and native HTML5 `draggable` (whose browser drag ghost blocks custom FLIP layout previews and dual inner/outer drop zones).

## Consequences

- `Cards` and `List` share one geometry/drag/selection controller (`useGridCardDrag`, `useFolderEntrySelection`) with uniform `F2` rename, `Escape` clear, multi-select, and descendant guards.
- Because `move_paths` registers self-writes that suppress the filesystem watcher, Rust `move_paths` must check post-rename `dst` paths (`dst.is_file()` / `dst.is_dir()`) to keep `Vault`, `asset_index`, timestamps, and Tantivy in sync immediately.
- Dragging a card toward slot 0 when slot 0 is a folder moves into that folder only if dropped inside its inner pocket; dragging to its outer edge/padding reorders before it and switches to `manual` sort.
