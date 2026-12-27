---
sidebar_position: 11
---

# Folder View

Folder View is a first-class way to browse a vault folder. It is separate from
[the Bases engine](./bases.md): clicking a folder opens a native folder leaf
with rich previews, while opening a `.base` file opens a Bases leaf. Folder
state is stored machine-locally in `WorkspaceDb` (`folder_view_state`) and never
adds metadata files to your vault (`ADR-0138`).

---

## Opening a Folder

- Click a folder's **name** in the File Explorer to open it as a Folder View.
- Use its **chevron** to expand or collapse the folder in the tree.
- Folder links resolve to the Folder View surface, and Back/Forward history is
  scoped to the tab so moving between folders does not disturb other tabs.

## Layouts

Switch between two layouts from the toolbar:

- **Cards** — a responsive grid with note previews, cover images and property
  chips.
- **List** — compact rows for dense folders.

## Sorting & Filtering

- Sort by **Name**, **Modified**, **Created**, **Kind** or **Manual** order,
  ascending or descending.
- Toggle **Folders first** independently of the sort field.
- Search within the current folder from the toolbar.
- **Manual** order is remembered per folder and is local to the folder view.

## Creating & Moving Items

- Use **New** to create a note or subfolder in the current folder.
- Use the toolbar's batch selection actions to move or delete selected items.
- Drag entries from one folder to another: dropping on a folder card moves
  them into that folder; dropping on the outer edges/gaps reorders slots and
  switches the folder to **Manual** sort. Self- and descendant-drop cycles are
  rejected.
- Drop files from your operating system onto the folder view to import them:
  Markdown files become notes, other files are saved as attachments. Name
  collisions are suffixed rather than overwritten.

## Keyboard & Selection

- Arrow keys move a WAI-ARIA grid/list cursor (with Home, End, PageUp and
  PageDown).
- `F2` renames, `Escape` clears selection, `Cmd/Ctrl+A` selects all, and
  `Delete`/`Backspace` removes the selection after confirmation.
- Selection actions swap into the toolbar instead of opening a separate modal.
