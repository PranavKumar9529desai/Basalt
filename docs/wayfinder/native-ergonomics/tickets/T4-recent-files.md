# T4: Recent Files LRU Dock View and Palette Switcher

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Track recently opened notes in a bounded LRU list with a dock view and a command-palette switcher entry.

## Context

Source: recent-files-obsidian by tgrosinger (1,210,278 downloads). Inspected main.ts: single-file plugin, listens on file-open workspace event, maintains recentFiles array of path plus basename, registers RecentFilesListViewType ItemView side-dock panel with redraw on open, clear-list and close pane menu items, omit-bookmarked-files setting via bookmarks plugin API.

Basalt equivalent: active note changes flow through useActiveNoteStore and tab open events. No LRU history exists.

## Deliverable

- Bounded LRU store (max 20) of note paths updated on active-note change, persisted in localStorage.
- Dock view registration showing recent notes newest-first with click-to-open and clear-list action.
- Palette command app:open-recent pre-populating the switcher when query is empty.
- Characterization test: opening notes pushes newest-first, duplicates move to front, deleted notes drop out.

## Resolution

Implemented `useRecentsStore` in `apps/desktop/src/renderer/features/tabs/store/recents.ts` (bounded 20, dedupe move-to-front, localStorage write-through), `DockRecentFiles.tsx` dock view registered in `viewRegistry`, and `app:open-recent` palette command pre-populating QuickSwitcher via `Overlays.tsx` getRecentPaths. 6 recents + 3 dock characterization tests pass.
