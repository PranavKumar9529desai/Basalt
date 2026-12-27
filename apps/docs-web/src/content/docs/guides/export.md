---
title: "Export & PDF"
description: "Basalt's PDF note export through the system print pipeline, with page setup, embedded media, math, Mermaid and theme-baked output."
section: guides
archetype: guide
order: 19
group: "Views & Workflows"
---
Basalt's note export produces a PDF through the system print pipeline. It does
not write a PDF file directly: it renders the note with the reading-mode
renderer off-screen, applies page CSS, and calls the browser's print dialog,
where you choose **Save as PDF** (or a printer).

---

## Exporting a note

1. Open the Markdown note you want to export.
2. Press `Cmd/Ctrl+Shift+P` or run **Export as PDF** (`export:note`) from the
   command palette. The command is available when a Markdown note editor is
   active.
3. Set the options in the **Export as PDF** dialog.
4. Click **Export**. Basalt builds the print render, sets the document title and
   opens the system print dialog.

The export dialog offers:

| Option | Behavior |
| :--- | :--- |
| **File name** | Defaults to the note name. Illegal filename characters are stripped when the print title is applied; a blank name becomes `Untitled`. |
| **Page Size** | `A4`, `Letter` or `Legal`. |
| **Orientation** | `Portrait` or `Landscape`. |
| **Font Size** | Slider from `10` to `20` px; default `14` px. |
| **App color theme** | On by default. When off, print styles force black text, white backgrounds and neutral borders/shadows. |
| **Frontmatter properties** | Shown only when the note starts with frontmatter; on by default. |
| **Images** | Shown only when the note contains Markdown image syntax or any `![[...]]` embed; on by default. |
| **Tables** | Shown only when the note contains a Markdown table; on by default. |
| **Code blocks** | Shown only when the note contains a fenced code block; on by default. |

---

## How the print render works

Export reuses the reading-mode CodeMirror stack in a hidden, read-only,
document-scoped render container. That means the rendered content matches
Reading View rather than re-parsing Markdown with a second renderer:

- math, Mermaid diagrams, DQL results, callouts, tables, syntax-highlighted code
  blocks and frontmatter properties render through their normal widgets;
- relative links, embeds and media resolve against the source note's path, not
  whichever note happens to be active;
- note embeds render their full content when printing: embed chrome is hidden
  and the inline 4000 px clip is lifted. Basalt waits for note embeds to reach a
  settled state (up to a 4 second timeout), then waits 500 ms for other block
  widgets before opening the print dialog.

The print stylesheet sets `@page` margins to `20mm 18mm 25mm 18mm` (left/right
18 mm, top 20 mm, bottom 25 mm) and prints only the export container. The rest
of the app is hidden with `@media print`.

### Current scope and limits

- There is no direct PDF file writer, target-path picker, custom-margin field,
  page-number footer, header/footer option or "page break" control. Those come
  from the system print dialog and the fixed print stylesheet.
- Page breaks are whatever the browser's print layout produces.
- Drawings have their own vector/raster export in the drawing pane — see
  [Drawing](/docs/guides/drawing). Bases export their current query result as CSV; see
  [Bases](/docs/guides/bases).

