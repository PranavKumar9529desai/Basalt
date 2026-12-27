---
title: "Drawing"
description: "A native Excalidraw workspace backed by Obsidian-compatible drawing files, theme-aware canvases and SVG/PNG export options."
section: guides
archetype: guide
order: 17
group: "Views & Workflows"
---
Drawing is a native Excalidraw workspace backed by two Obsidian-compatible file
formats:

- `.excalidraw` — plain Excalidraw scene JSON.
- `.excalidraw.md` — the Obsidian Excalidraw plugin's Markdown shell
  (`excalidraw-plugin: parsed` frontmatter, `# Excalidraw Data`,
  `## Text Elements`, and a `## Drawing` block).

Basalt reads both plain `json` and LZString `compressed-json` blocks in
`.excalidraw.md` files. Scene saves write plain `json`; saving an existing
Obsidian shell updates only the `## Drawing` block so the rest of the Markdown
is preserved. Editing the file in **Raw Markdown** mode and saving writes the
edited text verbatim. New drawings are created as `.excalidraw.md` shells.

Create a drawing with `Cmd/Ctrl+Shift+D`, the ribbon action **New drawing**, or
the command palette command **Create New Drawing** (`app:new-drawing`). Open an
existing drawing from the File Explorer, switcher or a link.

---

## Editing

The full Excalidraw toolset is lazy-loaded when a drawing leaf mounts: shapes,
arrows, freehand drawing, text, frames, images, libraries, selection and
transform tools. Drawings are keyed in the vault as drawing leaves (not plain
assets), so they participate in the graph as note-like documents and in search.

The canvas background is transparent and sits over the pane's theme surface
token (`--sat-surface-1`). Theme switches repaint the surface and the drawing
follows live; scenes store `viewBackgroundColor: "transparent"`. The
canvas-background color picker is disabled so a per-file solid background cannot
break theme matching. Dark mode maps drawing colors to Excalidraw's
invert/hue-rotate result in code rather than applying a CSS filter to the whole
canvas, so strokes and pasted images stay responsive and stored scene colors
remain unchanged. Excalidraw's grid dots still use its upstream hardcoded
colors.

### Drawing settings menu

The gear button at the top-right of the drawing pane opens **Drawing settings**:

- **Canvas / Raw Markdown** — toggle between the Excalidraw scene and the raw
  file text. Switching to Raw Markdown serializes the current scene into the
  shell text; switching back parses the edited text into the scene. Editing raw
  text and saving writes it verbatim.
- **Zoom to fit** — fit all elements in the viewport (canvas mode only).
- **Export → SVG** / **PNG** — download the current drawing with the live theme
  surface color baked in as a solid background.
- **Library → Load from URL** — prompts for an `.excalidrawlib` URL, fetches it
  and merges its items into the Excalidraw library.

Five shape packs are preloaded into the library once per session: UML/ER,
flowchart, system design, network and wireframe. They merge with, rather than
replace, your own library.

### Links, cards and images

- **Wikilinks** — a text element containing `[[Note]]` or `[[Note|alias]]`
  becomes a clickable link that opens the note (or reveals a folder).
- **Dragging a note from the File Explorer** onto the drawing creates a linked
  rectangle card with bound title text; clicking its link opens the note.
- **Pasted or dropped images** are handled through Excalidraw's own image path
  (with a clipboard fallback that reads the OS clipboard when the paste event
  carries no image). Embedded image files live in the scene's `files` map, not
  in the note attachment folder.
- **Note transclusion frames** — an element whose text, link or custom data
  carries an Obsidian embed such as `![[Note]]`, `![[Note#Heading]]` or a
  `basalt://transclude/...` URI renders a live overlay panel with the note's
  text (frontmatter stripped, headings/block subpaths resolved). The overlay
  follows pan/zoom, offers an open-note button, and shows a **Missing note** card
  when the note or section cannot be resolved. In SVG/PNG export, transcluded
  note text is materialized into the frame (title plus up to 12 lines) so exports
  are not blank boxes. These frames are metadata on ordinary elements; a
  standard Excalidraw frame does not automatically transclude a note.

---

## Embeds, previews and search

- `![[drawing.excalidraw.md]]` (or `.excalidraw`) in a note renders a live
  vector SVG preview using the current theme and a transparent background. If
  the scene is empty or cannot load, the embed falls back instead of breaking
  the note.
- In Folder View and other preview surfaces, drawings render the same SVG
  preview (with a Drawing placeholder while loading).
- Non-deleted text elements are extracted into vault search and previews. For
  `.excalidraw.md` files Basalt merges the `## Text Elements` lines with text
  elements in the scene JSON, de-duplicating identical strings.

---

## Saving and conflicts

Drawing saves are owned by the document authority: scene changes are debounced
by 400 ms and saved through the vault write lane with a revision check. An
external change to the file shows a conflict banner with **Keep mine** and
**Reload from disk** actions. Camera viewport (scroll/zoom) is persisted in workspace view
state with the leaf, and the lazy vendor island stays mounted while the leaf is
hidden.

---

## Known limits

- Excalidraw 0.18 is pinned upstream; its grid-dot colors are not theme tokens.
- There is no per-drawing background color override — the global theme surface
  is always the background.
- Dark-mode PNG exports with embedded raster images inherit an upstream
  Excalidraw dark-image filter quirk (tracked upstream as excalidraw#8365); SVG
  and PNG exports otherwise match the theme surface.
- The drawing canvas is an Excalidraw vendor surface; host shell chrome follows
  Basalt tokens, while upstream Excalidraw controls are styled through a token
  bridge.

