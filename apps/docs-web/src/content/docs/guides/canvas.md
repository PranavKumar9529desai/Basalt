---
title: "Infinite Canvas"
description: "Canvas is a freeform 2D workspace for arranging notes, media, links and text cards spatially. Basalt reads and writes the open JSON Canvas 1.0 format in .canvas files."
section: guides
archetype: guide
order: 16
group: "Views & Workflows"
---
Basalt reads and writes the open **JSON Canvas 1.0** format in `.canvas` files. Unknown node types are preserved verbatim through `UnknownCardNode`, so a document created by another tool does not lose data when opened and saved here.

---

## Creating and opening canvases

- Use the ribbon action **New canvas** or the command palette command
  **Create New Canvas** (`app:new-canvas`).
- Open any existing `.canvas` file from the File Explorer, quick switcher or a
  link; it opens in the canvas leaf.

---

## Cards and content

The floating toolbar at the top of the canvas contains:

- **Add card** — add an empty text card (double-clicking empty canvas does the
  same).
- **Add note from vault** — place an existing Markdown note on the canvas.
- **Add media / asset from vault** — place an image, audio/video file, PDF or
  other vault asset.
- **Add web link** — add a link card.
- **Add group** — add a labelled group frame.
- **Zoom to fit** — fit all cards in the viewport.

Right-clicking empty canvas offers **Add text card**, **Add note from vault**
and **Paste**. Dragging a note from the File Explorer onto a canvas creates a
file card; pasting or dropping an external file/image saves it through the
normal attachment pipeline and places a file card.

### Text cards

Text cards hold Markdown and render with the normal reading-mode renderer
(including links, images, tables and code). Double-click a card to edit it.
While editing, `Escape` cancels and `Cmd/Ctrl+Enter` or clicking outside
commits. Selected cards expose corner resize handles.

### File cards

A file card shows a header with the note/file name and an open action, plus a
body:

- Markdown notes render their current content read-only in the card. Double-click
  the header or use the open button to open the note (folders are revealed in
  the File Explorer instead).
- Images render as images; audio and video render with playback controls.
- Other file types show a file card with their name and path.

### Link cards

Link cards edit a URL in place (`Enter` saves, `Escape` cancels) and offer
**Open in browser**. A valid URL renders a live page preview inside an iframe
with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups
allow-presentation"`. The preview is interactive only while the card is
selected; clicking an unselected card selects it. Sites that refuse framing
will not display inside the card.

### Group frames

Groups are labelled visual boundaries with a border, a 10%-tinted fill and a
label chip. New groups get the label **Group**; labels and colors already stored
in the file are rendered. Selected groups can be resized.

**Current limitation:** a group is a visual container, not a transform parent.
Dragging or resizing a group does **not** move the cards inside it. Existing
group colors are displayed but there is no group label/color editor in the
toolbar yet.

### Unknown nodes

A node whose `type` is not one of the known JSON Canvas types is kept as an
unknown card and written back unchanged when the canvas is saved.

---

## Connections

- Drag from any of the four side handles on a selected/hovered card to another
  card's handle to create a directed connection. New edges use the accent stroke
  and a closed arrowhead.
- Drag a connection from a handle onto empty canvas to get a dashed ghost card
  preview; completing the gesture creates a text card connected to the source
  card.
- Edges from imported `.canvas` files render their stored color, label and
  arrowhead data. They round-trip on save.
- Right-click an edge to open its context menu. **Add label** is present in the
  menu, but the current Canvas view does not wire a label editor to it, so the
  action has no visible effect. **Delete edge** removes the edge.
- There is currently no edge color or arrowhead editor in the UI.

Card/node colors from the file (`1`–`6` presets or custom colors) are rendered
and preserved on round-trip. The canvas toolbar does not ship a color picker.

---

## Navigation, selection and editing

| Action | Control |
| :--- | :--- |
| Pan | Middle-button or right-button drag, or hold `Space` and drag with the left button. |
| Zoom | Mouse wheel or trackpad pinch; zoom range is `0.1` to `4`. |
| Box select | Left-drag on empty canvas. |
| Delete selection | `Backspace` / `Delete`, or right-click a node/edge and choose Delete. |
| Copy / paste | Internal copy/paste preserves node snapshots; repeated pastes cascade by 80 px. Copying canvas cards also writes plain text to the OS clipboard so pasting into a note yields wikilinks, URLs and text. |
| Group selection | Right-click a node and choose **Group**, or run the canvas group-selection command when two or more nodes are selected. |
| Zoom to fit | Use the toolbar's **Zoom to fit** action. |

Grid snapping is **always on** at 12 px; there is no snap toggle in the toolbar.
Smart alignment guidelines also appear while moving cards.

The camera viewport is saved in workspace view state. Canvas documents are
owned by the document authority: edits mark the leaf dirty and autosave on a
500 ms debounce. If an external edit changes the `.canvas` file, a conflict
banner lets you keep your version or reload the disk version.

---

## Current limits

- No color picker, edge-label editor, edge-color editor or arrowhead editor.
- Groups do not move their children and cannot be renamed from the UI yet.
- Snap-to-grid is fixed on; there is no toolbar toggle.
- A link card's live preview depends on the remote site allowing iframe
  embedding.

