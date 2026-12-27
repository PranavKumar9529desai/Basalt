---
sidebar_position: 12
---

# Drawing

Basalt includes native handwriting and diagramming backed by Excalidraw, saved
in Obsidian-compatible files:

- `.excalidraw` — plain Excalidraw scene JSON.
- `.excalidraw.md` — Obsidian's Markdown wrapper format (frontmatter plus the
  Excalidraw scene block), so the same file works in both apps.

Create a new drawing with <kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> or
run `Create New Drawing` from the command palette.

## What is native

- **Theme-matched canvas** — the drawing surface uses the editor's theme
  surface colour. Switching themes repaints the pane and the drawing follows;
  files always store a stable transparent background value and never hardcode
  a theme colour.
- **Searchable text** — drawing text is extracted during indexing, so search
  results and previews can find content inside drawings.
- **Embeds & transclusion** — `![[drawing.excalidraw]]` renders a preview in
  notes; Excalidraw frames can also reference vault notes. Preview thumbnails use
  the same theme surface as the rest of Basalt.
- **Exports** — the pane exports SVG and PNG, with either a transparent
  background or a theme-matched solid background; dark-mode colour mapping
  matches Excalidraw's own filter math.
- **Full editor** — the complete Excalidraw toolset (shapes, arrows, freehand,
  text, frames, images, libraries) is lazy-loaded only when a drawing leaf
  mounts.

## Tips

- Keep related drawings and their referenced notes in the same folder tree;
  relative note references resolve against the drawing file's location.
- Use frames to slice a large board into composable pieces that can be
  transcluded into notes.
- Drawings are vault assets: they do not enter the note graph, but their text
  is searchable and they appear in Bases/folder previews.
