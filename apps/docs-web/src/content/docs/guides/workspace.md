---
title: "Workspace"
description: "The imperative-DOM shell around your notes: panes, splits, tabs, docks, ribbon, layout presets, bookmarks, recents and persistence."
section: guides
archetype: guide
order: 7
group: "Views & Workflows"
---
The workspace is the imperative-DOM shell around your notes: panes and splits,
tabs, left and right docks, the ribbon, workspace layout presets, bookmarks,
recent files, and file recovery. Layout and per-leaf view state persist per
vault, so reopening Basalt restores where you left off.

---

## Panes, Tabs, and Splits

Split the main area horizontally or vertically and move between panes.

| Action | Command / shortcut |
| :--- | :--- |
| Split pane right | **Split Pane Right** (`Cmd/Ctrl+\`) |
| Split pane down | **Split Pane Down** (`Cmd/Ctrl+Shift+\`) |
| Close pane | **Close Pane** (`Cmd/Ctrl+Alt+W`) |
| New tab | Tab-strip `+` button or **New Tab** |
| Duplicate current tab | **Duplicate Current Tab** |
| Close current tab | `Cmd/Ctrl+W` (a pinned tab unpins first) |
| Close other tabs / tabs to the right / all tabs | Commands of the same names; pinned tabs are skipped |
| Reopen closed tab | **Reopen Closed Tab** |
| Pin / unpin current tab | **Pin/Unpin Current Tab** |
| Next / previous tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| Go to tab 1–8 / last tab | `Cmd/Ctrl+1`–`Cmd/Ctrl+8` / `Cmd/Ctrl+9` |
| Back / forward in tab history | `Alt+Left`/`Alt+Right` or `Cmd/Ctrl+[`/`Cmd/Ctrl+]` when not editing; also `Cmd/Ctrl+Alt+ArrowLeft`/`ArrowRight` |
| Toggle stacked tabs | **Toggle stacked tabs** |

- Drag a tab within its strip to reorder, across panes to move it, or onto a
  dock to place it there. Dropping on a pane edge splits; dropping in the
  center joins that pane. A drop overlay previews the target; `Esc` cancels a
  drag.
- The tab context menu offers **Copy path**, split actions, and close actions.
  The pane's overflow menu (**All tabs**) lists every tab in that pane and
  offers split, stacked-tab, and close actions.
- Click the note title or press `F2` to edit the note name inline; `Enter` or
  blur commits and `Esc` cancels.
- **Stacked tabs** stacks tab headers as a vertical strip above the active
  note; the pane remembers the stacked setting.
- Each leaf keeps its own back/forward history. Moving or hiding a leaf keeps
  its view mounted — Basalt mounts a view once on stable leaf content and does
  not remount it on tab moves.

## Side Docks and Ribbon

The left and right docks frame the main panes. Drag a dock sash to resize it;
dragging below the collapse threshold collapses the dock, and double-clicking
the sash resets its width. Each dock has one ribbon of views:

- **Left dock:** Files, Search, Bookmarks, Recent files.
- **Right dock:** Backlinks, Outgoing links, Tags, Calendar.

Open a view from the ribbon or its command (`dock:open-file-explorer`,
`dock:open-search`, `dock:open-bookmarks`, `dock:open-recent-files`,
`dock:open-backlinks`, `dock:open-outgoing-links`, `dock:open-tags`,
`dock:open-calendar`). Opening a view that is already present reveals it
instead of creating a duplicate. Clicking the ribbon button for the active
right-dock view collapses the dock.

| Toggle | Shortcut |
| :--- | :--- |
| Left dock | `Cmd/Ctrl+B` when not editing, or `Cmd/Ctrl+Alt+B` |
| Right dock | `Cmd/Ctrl+Alt+R` |
| Both docks | **Toggle both docks** (no default shortcut) |

The far-left ribbon holds quick actions — new note, Backlinks, Tags, Search,
new canvas, graph view, insert template, today's daily note, calendar, new
drawing, new board, new calendar — followed by any plugin-contributed ribbon
items. The bottom holds the Basalt button and Settings. Right-dock ribbon
items highlight the active view.

## Workspace Layouts

Four commands apply one-step layout presets from the command palette. They are
layout actions, not saved named workspace collections, and have no default
shortcuts.

| Command | Result |
| :--- | :--- |
| **Workspace: Default layout** | Collapses the main area to one pane; opens Files in the left dock at width 260, and activates Backlinks in the right dock at width 280 while keeping it collapsed |
| **Workspace: Writing layout (distraction-free)** | Collapses the main area to one pane and collapses both side docks |
| **Workspace: Review layout (split + backlinks)** | Collapses to one pane, splits the active leaf into a second pane, collapses the left dock, and opens Backlinks in the right dock at width 320 |
| **Workspace: Split layout (side-by-side panes)** | Splits the active leaf into a second pane, collapses the right dock, and opens Files in the left dock at width 260 |

If the preferred right-dock view is unavailable, Review falls back to Tags;
if the preferred left-dock view is unavailable, Split expands the left dock
instead.

---

## Navigation

### Command palette

`Cmd/Ctrl+P` opens the command palette. It fuzzy-matches commands, ranks
recently used commands, and lets you pin favorite commands from the palette
for quick access. Results show their assigned hotkeys. Commands with
multi-step flows (for example bookmarking a note into a group, or picking a
quick-switch target) show inline prompt steps that support keyboard navigation
with `Enter` to select and `Esc` to go back or close. Pinned commands and
recent-command history persist in workspace state.

### Quick Switcher

`Cmd/Ctrl+O` opens **Quick Open File**. It fuzzy-matches vault paths with
Nucleo, favors recent files on an empty query, and supports opening in a new
tab or split and creating a missing note. See [Search](/docs/guides/search) for the
Quick Switcher key table and vault search.

---

## Bookmarks

The **Bookmarks** view (`dock:open-bookmarks`) lives in the left dock and
persists per vault. Bookmarks can point to files, folders, searches, headings,
and nested groups.

| Command | Purpose |
| :--- | :--- |
| **Toggle Bookmark for Active File** | Add or remove the active file |
| **Bookmark Active Note…** | Pick a group, then enter an optional custom title (empty uses the default title) |
| **Bookmark Active Note's Folder…** | Pick a group for the current note's folder |
| **Bookmark Active Search…** | Bookmark the active search query |
| **Open Bookmarked Item…** | Choose from all bookmarked items and open it |
| **Remove Bookmark for Active Note** | Remove the active note's bookmark |
| **Reload Bookmarks** | Reload persisted bookmarks |
| **New Bookmark Group** | Create a group |
| **Collapse All / Expand All Bookmark Groups** | Fold or unfold the tree |

In the dock:

- File bookmarks open the note; the context menu's **Open to the side** opens a
  split. Heading bookmarks jump to the heading.
- Folder bookmarks reveal the folder in Files; search bookmarks open vault
  search with their query.
- Right-click a bookmark for **Open**, **Open to the side**, **Rename**, or
  **Remove bookmark**.
- Right-click a group for **New sub-group**, **Rename**, or **Delete group**.
- Groups show descendant counts and can be collapsed. The empty state reads
  **No bookmarks**. The active file is highlighted in the list.

## Recent Files

The **Recent files** view (`dock:open-recent-files`) lists recently opened
notes newest-first. The recents model keeps up to 55 entries with per-kind
quotas: 25 Markdown notes, 10 canvas/drawing entries, 10 images, and 10 other
files.

- Click a row to open the file; hover a row to reveal its remove (`×`) button.
- **Clear recent files** empties the list.
- The empty state reads **No recent files** with the hint that opened notes
  appear here newest-first.
- The Quick Switcher shows recents first on an empty query.

## File Recovery

Run **File Recovery: Restore deleted notes** from the command palette to open
the recovery modal. It supports Markdown, canvas, drawing, and base leaves.

- Search for a file or pick one from the file list; opening the modal from a
  note preloads that path.
- The timeline lists snapshots newest-first with timestamp and reason
  (`edited`, `deleted`, or `restored`).
- Select a version to preview its content. Toggle **Show changes** to compare
  versions; snapshots over the 256 KB diff limit show a message asking you to
  turn off changes to preview or restore.
- **Restore** asks for confirmation, writes the snapshot back as the current
  version, and reloads the timeline. A notice shows `<name> restored` with an
  **Open restored note** action.

## Persistence

Workspace layout state is stored in the vault's workspace database (snapshot
version 5): pane splits and sizes, tabs and pin state, stacked-tab settings,
dock widths and collapsed state, the active leaf, open explorer folders,
recents, and command-palette pins and recents. Each leaf also has persisted
view state — for the editor that includes cursor, selection, scroll position,
folds, source-mode preference, and collapsed Properties state; other views
store their own state. Opening the same note in multiple panes is allowed and
stays synchronized through the shared document.

Saves are debounced while working and flushed on quit or vault switch. On
boot, missing paths are pruned from restored leaves and history, and a corrupt
or unsupported snapshot falls back to the default layout rather than blocking
startup.

## Related

- [Editor](/docs/guides/editor) — editing, reading and source modes
- [Search](/docs/guides/search) — full-text results and Quick Switcher behavior
- [Themes and appearance](/docs/guides/themes-and-appearance) — theme picker and appearance settings
- [Commands reference](/docs/reference/commands) — palette command catalog
- [Keybindings reference](/docs/reference/keybindings) — default shortcuts and overrides
- [Settings reference](/docs/reference/settings) — persisted configuration keys

