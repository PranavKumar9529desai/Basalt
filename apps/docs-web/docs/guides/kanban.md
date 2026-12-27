---
sidebar_position: 14
---

# Kanban Boards

Basalt opens and edits Obsidian Kanban-plugin board notes natively. A board is a Markdown note with a `kanban-plugin` frontmatter marker; the Rust format engine (`crates/basalt-kanban`) parses the board structure and writes it back while preserving unrecognized content in place.

:::note Compatibility scope
The board format is designed to round-trip notes created by the Obsidian Kanban plugin, and unknown lines are preserved rather than discarded. That is not a blanket guarantee that every plugin feature renders in Basalt — see [Limits](#limits) below for what this build does and does not support.
:::

## Creating and Opening a Board

- Run **Create New Board** (`kanban:create-board`) from the command palette or workspace ribbon. It creates an untitled `.kanban.md` note with the default board shell: `kanban-plugin: board` and three empty lanes — `## To Do (0)`, `## In Progress (0)`, `## Done (0)`.
- Create a Markdown note whose frontmatter contains `kanban-plugin: board`, `list`, or `table` and whose body parses structurally as a board. The marker is authoritative: a note without the marker opens as Markdown even if it contains checkbox lines.
- If a marker note has a structural parse error (for example unterminated frontmatter or content after the archive), classification fails soft and the note opens as **Markdown** so nothing is lost.
- Run **Open Kanban Board as Markdown** (`kanban:open-as-markdown`) while a board tab is active to open the same note as raw Markdown in a new tab.

## File Format

```markdown
---
kanban-plugin: board
---

## Backlog

- [ ] Research Tantivy query syntax
- [ ] Design theme picker modal

## In Progress

- [ ] Implement Kanban drag-and-drop

## Done

- [x] Set up Docusaurus docs website
```

### Structure

- **Lanes** are ATX headings (`## To Do`). Any heading becomes a lane.
- A trailing `(<digits>)` on a lane heading is parsed as a WIP limit and shown as a lane counter, e.g. `## To Do (5)`. The limit is **not enforced** — cards are not rejected or blocked when the count is reached.
- A lane containing `**Complete**` between its heading and first card has that marker parsed for display only; the text stays in the file.
- **Cards** are checkbox list items (`- [ ]`, `* [ ]`, or `+ [ ]` with any checkbox character). Indented continuation lines under a card are preserved and counted (the card shows a `+N` continuation indicator).
- A trailing `^blockid` on the card's first line is parsed and hidden from the display title. New cards are created as `- [ ]` with a generated 7-character `[a-z0-9]` block id written back as `^id`.
- **Archive** is a thematic break (`***`) followed by a `## Archive` heading. Cards under it are shown in the archive panel rather than as lanes.
- Frontmatter, board prelude, raw/stray lines, the optional `%% kanban:settings` code block, and trailing-newline state are captured verbatim and kept in position when the board is saved. Board edits change only the affected lane/card lines; non-target lines are not reformatted.

## Working with Boards

### Cards and Lanes

- Add a card from the input at the bottom of a lane. The new card's position (Top/Bottom) comes from the board settings popover.
- Click a card title to rename it inline; the block id suffix is preserved.
- Each card has a checkbox that toggles between open (`[ ]`) and done (`[x]`). Other checkbox status characters are normalized to open when toggled.
- The card `⋯` menu offers **Archive** and **Delete** (permanent removal of the card line).
- Lane headers support inline rename, adding a lane, and deleting a lane. The default lanes `To Do`, `In Progress` and `Done` cannot be deleted; deleting another lane archives its cards (and drops that lane's raw lines). Archived cards can be restored into a lane or deleted permanently from the archive panel.
- Drag cards within a lane or across lanes to reorder them, and drag lanes to reorder lanes. Dragging is pointer-based with a preview overlay; dropping commits a board mutation and autosave writes it through the document write lane.

### Card Display

Card titles are rendered as **plain text**. Markdown formatting and `[[wikilinks]]` inside a title are not rendered or clickable on the board; the original Markdown stays untouched in the file.

Classic Kanban plugin metadata on the first line is shown as display-only chips:

- `@YYYY-MM-DD` date and `@@HH:MM` time
- `#tag` tags (first line only)

Emoji task signifiers (for example `📅`, `🔺`, `#tag` for task queries) are not converted into board chips; they remain part of the card title text. The board settings popover can hide date/time chips and tag chips for the current view.

### Saving and Conflicts

Board mutations autosave after a short debounce (450 ms) through the document authority with CAS revision checks. If the file changes externally while the board has unsaved or conflicting changes, a conflict banner offers **Keep mine** or **Reload from disk**. There is no separate board-level undo/redo history; use the underlying file/editor history or switch to the Markdown tab if you need raw editing.

### View Settings

The floating board settings popover controls session-local board display preferences:

- **New cards**: Bottom (append) or Top (prepend)
- **Lane width**: Narrow (240), Default (280), Wide (320)
- **Hide dates** and **Hide tags** chips

These preferences are not written to the note. An existing `%% kanban:settings` block in the file is preserved verbatim and is **read-only** in the board UI.

## Task Scanner Integration

Cards are ordinary Markdown checklist lines, so the task scanner indexes them along with tasks in other notes; task queries can list board cards as tasks. Keep the distinction in mind:

- A card's checkbox status (`[ ]` / `[x]`) is what the task scanner sees as task status; the lane heading is board structure, not task status.
- Moving a card between lanes does not rewrite its checkbox or task signifiers.
- Classic `@YYYY-MM-DD`, `@@HH:MM` and `#tag` chips are Kanban display metadata, not the task signifier model.

## Limits

- WIP limits on lane headings are displayed but never enforced.
- The `%% kanban:settings` block is preserved read-only; board preferences are per-view and not persisted into the note.
- Card titles are plain text on the board: no Markdown rendering, no clickable wikilinks, and no inline images.
- There is no board-level undo stack, no card search/filter, no query-backed card creation, and no automatic lane ↔ task-status synchronization.
- Unknown/raw lines are preserved when present, but a structurally invalid marker note falls back to Markdown instead of guessing at board structure.

## Related

- [Bases](./bases.md) — database-style views, including a `kanban` layout over notes or tasks
- [Task Format](./tasks/format.md) — emoji signifiers and task queries
