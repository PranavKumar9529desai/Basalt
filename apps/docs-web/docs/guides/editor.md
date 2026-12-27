---
sidebar_position: 1
---

# Editor

Basalt's note editor is a single CodeMirror 6 renderer shared by Live Preview,
Reading View, source mode, search previews, and PDF export snapshots. The same
Markdown syntax and block widgets drive all surfaces, so a table, formula,
callout, or Mermaid diagram does not change shape between editing and reading.

---

## Editing Modes

- **Live Preview** is the default. Markdown renders in place while the line
  under the caret stays editable.
- **Reading View** (`Cmd/Ctrl+E`, command **Toggle Reading View**) renders the
  note read-only with clickable links, resolved embeds, rendered properties,
  and the same reading stack used for export.
- **Source mode** (command **Toggle source mode**) shows raw Markdown,
  including frontmatter. It is toggled per tab and has no default shortcut.
- **Default view mode for new tabs** in Settings → Editor chooses between
  `Live preview` and `Reading view`.

Find & Replace is editor-owned: `Cmd/Ctrl+F` opens **Find…**, `Cmd/Ctrl+H`
opens **Replace…**, and `Esc` closes the panel. See
[Search](./search.md#find--replace-in-a-note) for its toggles and shortcuts.

---

## Markdown Rendering

The editor parses and renders:

- Headings 1–6 (ATX and setext), bold, italic, strikethrough, inline code,
  fenced code blocks with syntax highlighting, blockquotes, and horizontal
  rules.
- Colored highlights with `==text==`. Highlight colors can be changed from
  the formatting commands: default plus red, orange, yellow, green, blue, and
  purple.
- GFM tables as interactive grids. `Tab`/`Shift+Tab` move between cells,
  `Enter` navigates rows, hover controls add rows or columns, and the `</>`
  toggle reveals raw Markdown. `TBLFM` formulas are available through the
  table commands (insert/delete row or column, move column, sort, evaluate
  formulas, copy as CSV).
- Callouts written as `> [!type] Title`. Add `-` after the type to start
  collapsed or `+` to start expanded; the header is collapsible with a
  chevron.
- Footnotes with `[^id]` references and definitions.
- Math with KaTeX: `$...$` inline and `$$...$$` blocks. Currency such as
  `$100` is not treated as math.
- Mermaid diagrams in `mermaid` fenced blocks, rendered lazily. On first use in
  an untrusted vault, Basalt asks **Display Mermaid diagrams in this vault?**
  and stores the decision in `mermaidVaultTrust`. Diagrams re-render when the
  vault theme changes.
- HTML blocks sanitized through DOMPurify; raw inline HTML remains editable as
  source.
- Note embeds `![[Note]]` and local media embeds for images, audio, video, and
  PDF. Remote images render as chips and are not fetched in place. Note embed
  content is rendered read-only.

Task list syntax (`- [ ]`, statuses, dates, priorities) has its own reference
under [Tasks](./tasks/format.md).

## Slash Insert Menu

Type `/` at the start of a line or after whitespace in Live Preview or source
mode to open the insert menu. Type to fuzzy-filter labels and aliases.

Entries: Heading 1–6, Numbered list, Bullet list, Task list, Code block,
Quote, Divider, Link, Callout, Math block, Footnote, Text, Image, and Table.

- **Table** opens a size picker for 1–8 columns by 1–10 rows (default 3 × 3).
- **Footnote** inserts the next unused numbered reference and appends the
  matching definition at the end of the note.
- **Image** uses the attachment picker/save flow to insert an image embed.
- The menu does not open inside frontmatter, fenced code, math, inline code,
  raw HTML, or table cells.
- **Show slash command hint** in Settings → Editor shows the **Press / to insert
  blocks** hint on focused empty lines in Live Preview; it is off by default.

---

## Formatting and Selection

Formatting commands cover bold, italic, strikethrough, inline code, math,
comment, highlight (all colors), clear formatting, heading levels 1–6/body,
bullet/numbered/task lists, quote, and external links.

The **Show floating formatting toolbar** setting displays a toolbar on non-empty
mouse selections; it is **off by default**. Enable it in Settings → Editor to
show bold, italic, strikethrough, inline code, highlight colors, link, and
heading controls. Keyboard selections, right-click, and typing hide it.

### Common shortcuts

| Action | Shortcut |
| :--- | :--- |
| Save | `Cmd/Ctrl+S` |
| Rename note | `F2` |
| Toggle Reading View | `Cmd/Ctrl+E` |
| Bold / Italic / Strikethrough | `Cmd/Ctrl+B` / `Cmd/Ctrl+I` / `Cmd/Ctrl+Shift+X` |
| Add link | `Cmd/Ctrl+L` (also `Cmd/Ctrl+K` in the editor) |
| Add external link | `Cmd/Ctrl+Shift+L` |
| Follow link under cursor | `Alt+Enter` |
| Open link under cursor in new tab / split | `Cmd/Ctrl+Shift+Enter` / `Cmd/Ctrl+Alt+Enter` |
| Find / Replace | `Cmd/Ctrl+F` / `Cmd/Ctrl+H` |
| Delete line | `Cmd/Ctrl+Shift+K` |
| Duplicate line up / down | `Shift+Alt+ArrowUp` / `Shift+Alt+ArrowDown` |
| Select next / all occurrences | `Cmd/Ctrl+D` / `Cmd/Ctrl+Shift+L` |
| Toggle line comment | `Cmd/Ctrl+/` |

---

## Frontmatter Properties

A top-of-note YAML frontmatter block renders as a collapsible **Properties**
panel in Live Preview and Reading View (in source mode it stays raw YAML).

- Property rows show type icons and typed editors: text, number, checkbox,
  date, datetime, list chips, links, and an `Empty` placeholder for null.
- `tags` and `aliases` list fields offer vault autocomplete.
- **+ Add property** creates a key/value row; entering a key moves to its
  value, and `Enter` commits.
- Edit a key to rename it. List chips are removed with their `✕` button.
- Edits are applied as surgical span edits, preserving surrounding YAML,
  comments, formatting, and line endings. Clearing a list leaves it valid.
- Malformed YAML leaves the raw block editable instead of rendering the
  widget. Properties panel edits participate in the editor's undo history.

## Editor Settings and Lint-on-Save

Settings → Editor exposes these options:

| Setting | Default | Notes |
| :--- | :--- | :--- |
| Default view mode for new tabs | Live preview | Or Reading view |
| Readable line length | On | Centers and limits text width |
| Strict line breaks | Off | Single newline does not create a paragraph unless followed by two spaces |
| Show line numbers | Off | Editor gutter numbers |
| Fold heading / Fold indent | On / On | Collapse heading sections and indented blocks |
| Auto-pair brackets and quotes | On | Closes brackets and Markdown pairs |
| Show floating formatting toolbar | Off | Mouse-selection toolbar |
| Show slash command hint | Off | Empty-line `/` hint in Live Preview |
| Spellcheck | On | Highlights misspelled words in editor and note title |
| Spellcheck languages | OS locale | Hidden on macOS |
| Tab indent size | 2 spaces | 2 spaces, 4 spaces, or Tab |
| Vim key bindings | Off | Modal editing |
| Editor font size | 16 px | 10–36 px; `Ctrl/Cmd` + mouse wheel inside the editor |

Spellcheck skips code, math, frontmatter, and link-target syntax and offers
suggestions in the context menu. **Toggle spellcheck** is also a command.

Lint-on-save rules are individually opt-in and all default to off:

- **Lint: trim trailing whitespace** — strips trailing spaces/tabs on save but
  preserves lines ending in two or more spaces (hard line breaks).
- **Lint: collapse blank lines** — collapses repeated blank lines to one while
  preserving fenced code blocks byte-exact.
- **Lint: blank lines around headings** — ensures one blank line before and
  after headings.
- **Lint: normalize list markers** — converts `*` and `+` bullets to `-`.
- **Lint: sort frontmatter keys** — sorts top-level YAML keys alphabetically,
  preserving multi-line values.

## Reading View and Export

Reading View renders the same rich content without editing affordances. Code
blocks render as cards with a copy button, links are clickable, and embeds and
frontmatter resolve normally. PDF export snapshots this same reading surface
inside a hidden editor view, preserving math, Mermaid, code highlighting,
embeds, callouts, and tables. See [Export & PDF](./export.md) for page setup
and print behavior.

## Related

- [Properties](./properties.md) — frontmatter Properties panel and inline fields
- [Links and embeds](./links-and-embeds.md) — wikilinks, backlinks and note embeds
- [Attachments](./attachments.md) — paste, drag-and-drop and asset handling
- [Tags](./tags.md) — tag syntax and tag management
- [Workspace](./workspace.md) — splits, tabs, docks and navigation
- [Keybindings reference](../reference/keybindings.md) — default shortcuts and hotkeys
