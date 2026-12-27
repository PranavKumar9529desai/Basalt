---
title: "First five minutes"
description: "Verified default shortcuts and a first workflow for opening notes, navigating, searching and editing in your vault."
section: start-here
archetype: guide
order: 4
group: "Start Here"
---
Shortcuts below use `Cmd` on macOS and `Ctrl` on Linux and Windows
(`CmdOrCtrl` in the keybinding source). You can review or rebind shortcuts in
**Settings → Hotkeys**; the complete command catalog lives in
`packages/commands/src/commands.json` in the repository.

## Default shortcuts

| Action | Shortcut |
| :--- | :--- |
| Open command palette | `Cmd/Ctrl+P` |
| Quick Switcher (quick open file) | `Cmd/Ctrl+O` |
| Full-text Search view | `Cmd/Ctrl+Shift+F` |
| Create new note | `Cmd/Ctrl+N` |
| Create new drawing | `Cmd/Ctrl+Shift+D` |
| Add link (`[[...]]` around selection) | `Cmd/Ctrl+L` or `Cmd/Ctrl+K` |
| Follow link under cursor | `Alt+Enter` |
| Open link under cursor in new tab / new split | `Cmd/Ctrl+Shift+Enter` / `Cmd/Ctrl+Alt+Enter` |
| Toggle edit / reading view | `Cmd/Ctrl+E` |
| Save active file | `Cmd/Ctrl+S` |
| Rename active note | `F2` |
| Open Graph view | `Cmd/Ctrl+G` |
| Open Settings | `Cmd/Ctrl+,` |
| Open theme picker | `Cmd/Ctrl+Shift+T` |
| Export as PDF | `Cmd/Ctrl+Shift+P` |
| Toggle left dock / right dock | `Cmd/Ctrl+B` (when editor is not focused; alternative `Cmd/Ctrl+Alt+B`) / `Cmd/Ctrl+Alt+R` |
| Split pane right / down / close pane | `Cmd/Ctrl+\` / `Cmd/Ctrl+Shift+\` / `Cmd/Ctrl+Alt+W` |
| Next / previous tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| Switch to tab 1–8 / last tab | `Cmd/Ctrl+1`–`Cmd/Ctrl+8` / `Cmd/Ctrl+9` |
| Close active tab | `Cmd/Ctrl+W` |
| Zoom in / out / reset app zoom | `Cmd/Ctrl++` / `Cmd/Ctrl+-` / `Cmd/Ctrl+0` |
| Find / Replace in note | `Cmd/Ctrl+F` / `Cmd/Ctrl+H` |

In the editor, `Cmd/Ctrl+B` is Bold rather than the dock toggle; editor
formatting also includes Italic (`Cmd/Ctrl+I`) and Strikethrough
(`Cmd/Ctrl+Shift+X`).

## A first workflow

1. **Write a note.** Press `Cmd/Ctrl+N` for a new note, or pick an existing
   note from the file explorer or Quick Switcher (`Cmd/Ctrl+O`). Type in live
   preview; YAML frontmatter appears as properties at the top of the note.
   `Cmd/Ctrl+E` toggles edit/reading view.
2. **Connect notes.** Use `[[` or `Add link` (`Cmd/Ctrl+L`) to create a
   wikilink such as `[[Meeting notes]]`, then `Alt+Enter` to follow a link under
   the cursor. Open Backlinks, Outgoing links, Tags or Graph from the side dock
   (or the command palette); `Cmd/Ctrl+G` opens the Graph view directly.
3. **Explore from the command palette.** `Cmd/Ctrl+P` searches every command.
   Useful entries to try include `Create new base`, `Create New Canvas`,
   `Create New Drawing`, `Create New Board`, `Create New Calendar`,
   `Open theme picker`, `Export as PDF`, `Change Vault Location`,
   `Import Obsidian Settings` and `Revert Obsidian Settings Import`.
4. **Search the vault.** `Cmd/Ctrl+Shift+F` opens the full-text Search view
   with a rendered preview pane and Find & Replace. See
   [Search](/docs/guides/search) for modifiers such as `"exact phrase"`,
   `-exclude`, `tag:#work` and kind scopes like `:m`.
5. **Embed a live query.** Put a fenced `dataview` or `dql` block in a note to
   render a table from notes whose frontmatter matches:

   ````markdown
   ```dataview
   TABLE file.folder, status AS "Status"
   FROM #project
   WHERE status != "done"
   SORT file.name
   ```
   ````

   `LIST` and `TASK` work the same way. The
   [DQL overview](/docs/guides/dql/overview) covers sources, filters,
   `FLATTEN`, `GROUP BY`, sorting and limits.
6. **Query tasks too.** A fenced `tasks` block renders an interactive task
   list:

   ````markdown
   ```tasks
   not done
   sort by urgency
   ```
   ````

   See [Querying tasks](/docs/guides/tasks/querying) and the
   [task format](/docs/guides/tasks/format).
7. **Try the native views.** Create a `.base` file (`Create new base`) and open
   it for [Bases](/docs/guides/bases); create a `.kanban.md` board with
   `Create New Board` ([Kanban](/docs/guides/kanban)); create a
   [Calendar note](/docs/guides/calendar) from the palette; open a drawing
   with `Cmd/Ctrl+Shift+D` ([Drawing](/docs/guides/drawing)).
8. **Make it yours.** Open the theme picker with `Cmd/Ctrl+Shift+T` to preview
   and commit a bundled theme, or `Cmd/Ctrl+,` for all settings.

Continue with [Compatibility and limits](/docs/start-here/compatibility-and-limits) for
what is supported and what is not claimed.

