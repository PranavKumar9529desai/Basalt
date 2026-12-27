---
title: "Folder View"
description: "Folder View is a first-class way to browse and manage a vault folder, with sorting, filters, tree actions and bulk operations."
section: guides
archetype: guide
order: 8
group: "Views & Workflows"
---
Folder View is a first-class way to browse and manage a vault folder. It is
separate from [the Bases engine](/docs/guides/bases): clicking a folder opens a native
folder leaf with previews, while opening a `.base` file opens a Bases leaf.

Folder View state is stored machine-locally in `WorkspaceDb`
(`folder_view_state`) per folder — layout, sort, **Folders first**, and manual
order. No metadata file is added to your vault (`ADR-0138`).

---

## Opening a folder

- Click a folder's **name** in the File Explorer to open it as a Folder View
  leaf. Click its **chevron** to only expand or collapse the tree row.
- Folder links use the `folder://` URI form and resolve to Folder View.
- The toolbar shows a breadcrumb path plus **Back** / **Forward** history scoped
  to the leaf; navigating folders does not disturb other tabs.
- Entries open according to the standard leaf gesture: a plain click opens in
  the current leaf, middle-click opens in a new tab, and the entry menu has
  **Open**, **Open in new tab** and, for files, **Open to the right**.

---

## Layouts and previews

Switch layout from the toolbar's **Cards / List** segmented control.

- **Cards** (default) — a responsive virtualized grid of 5:6 cards.
  - **Note and asset cards** show a preview: Markdown notes render a live
    thumbnail; images show a cover; drawings render an SVG preview (falling back
    to a Drawing placeholder while loading); canvas/kanban/calendar and other
    notes show a type placeholder; PDFs and assets show a badge; empty notes
    show an **Empty note** placeholder. There are no property chips on these
    cards.
  - **Folder cards** show a folder-pocket shape with stacked previews of up to
    three immediate children (files preview, subfolders show a folder tile,
    remaining slots are blank paper) plus the folder name and item count. Hover
    or focus reveals a **New note in folder** action and the **Actions for
    folder** menu.
- **List** — compact virtualized rows showing icon, name, and metadata (item
  count for folders, size for assets, modified date for notes).

Folder cards accept OS file drops directly: dropping onto a folder card imports
into that folder, just like dropping onto the folder's open view.

---

## Sorting, filtering and manual order

The toolbar **Sort** menu provides **Name**, **Modified**, **Created**, **Kind**
and **Manual**. Defaults are **Name** ascending with **Folders first** enabled.

- The **Ascending / Descending** item toggles direction for non-manual sorts and
  is hidden while **Manual** is selected.
- **Folders first** is independent of the sort field, except in Manual order.
- **Search** (magnifier) opens a search row that filters the current folder's
  immediate entries by name substring; typing is debounced by 150 ms and
  `Escape` clears and closes search.
- Selecting **Manual** snapshots the current visible order as that folder's
  manual order. Manual order interleaves files and folders and ignores
  **Folders first** and direction. It is saved per folder.
- Dragging entries to reorder them while another sort is active switches the
  folder to **Manual** and shows a notice:
  "Switched sort to Manual order to preserve your arrangement."

The **More actions** menu contains **Refresh**, **Reveal in file explorer** and
**Reset** (restores the folder to default Cards/Name/Folders first state).

---

## Creating, renaming and moving

- **New** creates a note or subfolder in the current folder.
- The per-entry **Actions** menu (also right-click) offers:
  - **Rename** (`F2` with one selected item),
  - **Move to…** — opens a searchable folder picker,
  - **Duplicate** (non-folder entries),
  - **Open**, **Open in new tab**, **Open to the right** (files),
  - **Reveal in file explorer**, **Copy path**,
  - **Delete**.
- Drag an entry (or the current multi-selection) onto a folder card or row to
  move it there. Self-drop and dropping a folder into one of its descendants are
  rejected.
- Drag entries within the grid/list to reorder; as above, this switches to
  Manual order if needed.
- Drop files from the operating system onto the folder view (or a folder card):
  - Markdown files are created as new notes in the target folder.
  - Other files go through the attachment pipeline (including placement and
    content dedupe) and are moved into the target folder. If a name collides,
    the imported file gets a `-1`, `-2`, … suffix (up to 50 attempts) instead of
    overwriting an existing file.
- **Delete:** deleting a non-empty folder, or a selection containing a non-empty
  folder, opens a confirmation dialog warning that its contents will also be
  deleted. Deleting files or empty folders moves them to the system trash
  immediately. Folder View deletion does not show the File Explorer's
  unreferenced-attachment prompt.

---

## Selection and keyboard

Clicking a card/row opens it (see above). Selection is explicit:

- `Cmd/Ctrl`-click toggles an entry in the selection.
- `Shift`-click extends the selection from the anchor.
- When one or more entries are selected, the toolbar swaps to selection mode:
  item count, **Select all**, **Move to…**, **Delete**, and **Done**.
- Keyboard on the focused grid/list:
  - Arrow keys move a WAI-ARIA grid/list cursor (column-aware in Cards, linear
    in List).
  - `Home` / `End` jump to the first/last entry; `PageUp` / `PageDown` move four
    rows at a time.
  - `Escape` clears the selection.
  - `Cmd/Ctrl+A` selects all entries; for large folders Basalt fetches the full
    order in chunks of 1,000 paths.
  - `F2` renames when exactly one entry is selected.
  - `Delete` / `Backspace` deletes the selection (with the non-empty-folder
    confirmation above).

The list and card views are virtualized: large folders load pages on demand
while keyboard navigation, selection and search still address the full folder
contents.

