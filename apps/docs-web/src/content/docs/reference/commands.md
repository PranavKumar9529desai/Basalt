---
title: "Commands Reference"
description: "Complete catalog of the 233 commands declared in packages/commands/src/commands.json."
section: reference
archetype: reference
order: 1
group: "Reference"
---
Every declared command must have exactly one handler in the first-party command registry. The manifest supplies each command's ID, display name, category, and icon; it does **not** contain descriptions, so this page lists only verified metadata and default shortcuts.

Default shortcuts below are the defaults registered by the command declarations. `CmdOrCtrl` means `Cmd` on macOS and `Ctrl` on other platforms; see [Keybindings Reference](/docs/reference/keybindings) for hotkey syntax, `when` semantics, collisions, and per-vault overrides. A blank shortcut cell means the command has no default keybinding. Commands in `App` whose names begin with `dev:`/`dev:bench:` are developer/benchmark tools registered only in development or `VITE_BENCH=1` builds.

Shortcut qualifiers in parentheses (for example `editorFocused` or `!editorFocused`) are the binding's `when` clause; the `when` grammar is documented in [Keybindings Reference](/docs/reference/keybindings).

---

## General

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `command-palette:open` | Open command palette | `CmdOrCtrl+P` |

## File

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `bases:create` | Create new base | — |
| `note:rename` | Rename active note | `F2` |
| `app:new-file` | Create New Note | `CmdOrCtrl+N` |
| `file:create-folder` | Create new folder | — |
| `file:create-note-in-folder` | Create note in current folder | — |
| `file:create-note-in-new-tab` | Create note in new tab | — |
| `file:create-note-in-split` | Create note in split pane | — |
| `file:move-to-folder` | Move active note to folder... | — |
| `file:reveal-in-tree` | Reveal active note in vault tree | — |
| `file:copy-path` | Copy absolute path of active note | — |
| `file:copy-relative-path` | Copy vault-relative path of active note | — |
| `file:duplicate` | Duplicate active note | — |
| `file:reveal-in-system` | Reveal active note in system file manager | — |
| `file:open-in-default-app` | Open active note with default app | — |
| `file:open-random-note` | Open random note | — |
| `file:copy-basalt-uri` | Copy Basalt URI of active note | — |
| `app:new-canvas` | Create New Canvas | — |
| `app:new-drawing` | Create New Drawing | `CmdOrCtrl+Shift+D` |
| `kanban:create-board` | Create New Board | — |
| `calendar:new` | Create New Calendar | — |
| `app:delete-file` | Delete Current Note | — |
| `bookmark:active-file` | Toggle Bookmark for Active File | — |
| `bookmarks:reload` | Reload Bookmarks | — |
| `export:note` | Export as PDF | `CmdOrCtrl+Shift+P` |

## Editor

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `editor:save` | Save active file | `CmdOrCtrl+S` |
| `editor:toggle-view-mode` | Toggle Reading View | `CmdOrCtrl+E` |
| `editor:link` | Add link | `CmdOrCtrl+L`, `CmdOrCtrl+K` (`editorFocused`) |
| `editor:external-link` | Add external link | `CmdOrCtrl+Shift+L` (`editorFocused`) |
| `editor:follow-link` | Follow link under cursor | `Alt+Enter` (`editorFocused`) |
| `editor:open-link-in-new-tab` | Open link under cursor in new tab | `CmdOrCtrl+Shift+Enter` (`editorFocused`) |
| `editor:open-link-in-new-split` | Open link under cursor in new split | `CmdOrCtrl+Alt+Enter` (`editorFocused`) |
| `editor:toggle-line-numbers` | Toggle line numbers | — |
| `editor:insert-block-id` | Insert block id | — |
| `editor:jump-to-heading` | Jump to heading | — |
| `editor:toggle-readable-line-length` | Toggle readable line length | — |
| `editor:toggle-spellcheck` | Toggle spellcheck | — |
| `editor:fold-all` | Fold all | — |
| `editor:unfold-all` | Unfold all | — |
| `editor:toggle-fold` | Toggle fold | — |
| `editor:fold-more` | Fold more | — |
| `editor:fold-less` | Fold less | — |
| `editor:move-line-up` | Move line up | — |
| `editor:move-line-down` | Move line down | — |
| `editor:join-lines` | Join lines | — |
| `editor:toggle-task` | Toggle task status | — |
| `editor:toggle-source-mode` | Toggle source mode | — |
| `editor:find` | Find… | `CmdOrCtrl+F` (`editorFocused`) |
| `editor:replace` | Replace… | `CmdOrCtrl+H` (`editorFocused`) |
| `editor:select-all` | Select all | `CmdOrCtrl+A` (`editorFocused`) |
| `editor:cut` | Cut | `CmdOrCtrl+X` (`editorFocused`) |
| `editor:copy` | Copy | `CmdOrCtrl+C` (`editorFocused`) |
| `editor:paste` | Paste | `CmdOrCtrl+V` (`editorFocused`) |
| `editor:paste-formatted` | Paste as formatted text | `CmdOrCtrl+Shift+V` (`editorFocused`) |
| `editor:paste-plain` | Paste as plain text | — |
| `editor:search-selection` | Search for selection | — |
| `editor:delete-line` | Delete line | `CmdOrCtrl+Shift+K` (`editorFocused`) |
| `editor:duplicate-line-up` | Duplicate line up | `Shift+Alt+ArrowUp` (`editorFocused`) |
| `editor:duplicate-line-down` | Duplicate line down | `Shift+Alt+ArrowDown` (`editorFocused`) |
| `editor:insert-line-below` | Insert line below | — |
| `editor:select-parent-syntax` | Expand selection | — |
| `editor:select-next-occurrence` | Select next occurrence | `CmdOrCtrl+D` (`editorFocused`) |
| `editor:select-all-occurrences` | Select all occurrences | `CmdOrCtrl+Shift+L` (`editorFocused`) |
| `editor:toggle-comment` | Toggle line comment | `CmdOrCtrl+/` (`editorFocused`) |
| `editor:insert-task` | Insert task with date, priority and repeat | — |

## Tabs

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `tabs:toggle-stacked` | Toggle stacked tabs | — |
| `tabs:close-active` | Close Current Tab | `CmdOrCtrl+W` |
| `tabs:close-others` | Close Other Tabs | — |
| `tabs:close-right` | Close Tabs to the Right | — |
| `tabs:toggle-pin` | Pin/Unpin Current Tab | — |
| `tabs:new` | New Tab | — |
| `tabs:duplicate` | Duplicate Current Tab | — |
| `tabs:reopen-closed` | Reopen Closed Tab | — |
| `tabs:close-all` | Close All Tabs | — |
| `tabs:next` | Next Tab | `Ctrl+Tab` |
| `tabs:previous` | Previous Tab | `Ctrl+Shift+Tab` |
| `tabs:goto-1` | Go to Tab 1 | `CmdOrCtrl+1` |
| `tabs:goto-2` | Go to Tab 2 | `CmdOrCtrl+2` |
| `tabs:goto-3` | Go to Tab 3 | `CmdOrCtrl+3` |
| `tabs:goto-4` | Go to Tab 4 | `CmdOrCtrl+4` |
| `tabs:goto-5` | Go to Tab 5 | `CmdOrCtrl+5` |
| `tabs:goto-6` | Go to Tab 6 | `CmdOrCtrl+6` |
| `tabs:goto-7` | Go to Tab 7 | `CmdOrCtrl+7` |
| `tabs:goto-8` | Go to Tab 8 | `CmdOrCtrl+8` |
| `tabs:goto-last` | Go to Last Tab | `CmdOrCtrl+9` |
| `tabs:navigate-back` | Navigate Back | `Alt+ArrowLeft`, `CmdOrCtrl+[` (`!editorFocused`); `CmdOrCtrl+Alt+ArrowLeft` |
| `tabs:navigate-forward` | Navigate Forward | `Alt+ArrowRight`, `CmdOrCtrl+]` (`!editorFocused`); `CmdOrCtrl+Alt+ArrowRight` |
| `tabs:move-to-pane-left` | Move Tab to Pane on the Left | — |
| `tabs:move-to-pane-right` | Move Tab to Pane on the Right | — |
| `tabs:move-to-pane-up` | Move Tab to Pane Above | — |
| `tabs:move-to-pane-down` | Move Tab to Pane Below | — |

## Table

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `table:insert-row-above` | Insert Row Above | — |
| `table:insert-row-below` | Insert Row Below | — |
| `table:delete-row` | Delete Row | — |
| `table:insert-column-left` | Insert Column Left | — |
| `table:insert-column-right` | Insert Column Right | — |
| `table:delete-column` | Delete Column | — |
| `table:move-column-left` | Move Column Left | — |
| `table:move-column-right` | Move Column Right | — |
| `table:sort-ascending` | Sort Column Ascending | — |
| `table:sort-descending` | Sort Column Descending | — |
| `table:evaluate-formulas` | Evaluate Table Formulas | — |
| `table:copy-as-csv` | Copy Table as CSV | — |

## View

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `kanban:open-as-markdown` | Open Kanban Board as Markdown | — |
| `graph:open` | Open Graph View | `CmdOrCtrl+G` |
| `graph:open-local` | Open Local Graph for Active Note | — |
| `graph:animate` | Start graph timelapse animation | — |
| `graph:animate:radial` | Start graph radial ripple | — |
| `view:zoom-in` | Zoom in | `CmdOrCtrl++` |
| `view:zoom-out` | Zoom out | `CmdOrCtrl+-` |
| `view:zoom-reset` | Reset zoom | `CmdOrCtrl+0` |
| `view:reset-editor-font` | Reset editor font size | — |

## Bookmarks

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `bookmarks:create-group` | New Bookmark Group | — |
| `bookmarks:collapse-all` | Collapse All Bookmark Groups | — |
| `bookmarks:expand-all` | Expand All Bookmark Groups | — |
| `bookmarks:bookmark-active` | Bookmark Active Note… | — |
| `bookmarks:bookmark-folder` | Bookmark Active Note's Folder… | — |
| `bookmarks:bookmark-search` | Bookmark Active Search… | — |
| `bookmarks:open` | Open Bookmarked Item… | — |
| `bookmarks:remove-active` | Remove Bookmark for Active Note | — |

## Search

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `search:open` | Search Vault | `CmdOrCtrl+Shift+F` |
| `switcher:open` | Quick Open File | `CmdOrCtrl+O` |
| `app:open-recent` | Open Recent Files | — |

## App

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `app:open-settings` | Open Settings | `CmdOrCtrl+,` |
| `onboarding:import-obsidian` | Import Obsidian Settings | — |
| `onboarding:revert-obsidian-import` | Revert Obsidian Settings Import | — |
| `dev:editor-benchmark` | Run Editor Typing Benchmark | — |
| `dev:editor-benchmark-layout` | Run Editor Layout Probe (measure/layout per keystroke) | — |
| `dev:editor-benchmark-isolation` | Run Editor Typing Benchmark (Extension Isolation) | — |
| `dev:lens` | Toggle EditorLens (editor pipeline recorder) | — |
| `dev:lens-reset` | Reset EditorLens Measurement Window | — |
| `dev:lens-replay` | Write EditorLens Replay Fixture | — |
| `dev:lens-report` | Write EditorLens Report | — |
| `dev:render-report` | Run React Render Report (3s capture) | — |
| `dev:watchdog` | Toggle Main-Thread Watchdog | — |
| `dev:watchdog-report` | Write Watchdog Report | — |
| `dev:bench:search` | Run Search Modal Benchmark | — |
| `dev:bench:note-open` | Run Note Open Benchmark | — |
| `dev:bench:graph` | Run Graph Benchmark | — |
| `dev:bench:canvas` | Run Canvas Benchmark | — |
| `dev:bench:drawing` | Run Drawing Benchmark | — |
| `dev:bench:theme-carousel` | Run Theme Carousel Benchmark | — |
| `dev:bench:tti` | Run Boot / TTI Benchmark | — |
| `dev:bench:editor-typing` | Run Editor Typing Surface Benchmark | — |
| `dev:bench:editor-layout` | Run Editor Layout Probe Surface Benchmark | — |
| `dev:bench:editor-isolation` | Run Editor Extension Isolation Surface Benchmark | — |
| `dev:bench:bases` | Run Bases (.base) Benchmark | — |
| `dev:bench:folder-base` | Run Virtual Folder View Benchmark | — |
| `dev:bench:document-preview` | Run Document Preview Benchmark | — |
| `dev:bench:all` | Run All Surface Benchmarks | — |

## Vault

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `vault:pick-and-set` | Change Vault Location | — |
| `tags:rename` | Rename tag | — |
| `tags:delete` | Delete tag | — |
| `vault:file-recovery` | File Recovery: Restore deleted notes | — |

## Format

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `editor:bold` | Bold | `CmdOrCtrl+B` (`editorFocused`) |
| `editor:italic` | Italic | `CmdOrCtrl+I` (`editorFocused`) |
| `editor:strikethrough` | Strikethrough | `CmdOrCtrl+Shift+X` (`editorFocused`) |
| `editor:code` | Code | — |
| `editor:highlight` | Highlight | — |
| `editor:highlight-default` | Highlight: Default | — |
| `editor:highlight-red` | Highlight: Red | — |
| `editor:highlight-orange` | Highlight: Orange | — |
| `editor:highlight-yellow` | Highlight: Yellow | — |
| `editor:highlight-green` | Highlight: Green | — |
| `editor:highlight-blue` | Highlight: Blue | — |
| `editor:highlight-purple` | Highlight: Purple | — |
| `editor:clear-formatting` | Clear formatting | — |
| `editor:h1` | Heading 1 | — |
| `editor:h2` | Heading 2 | — |
| `editor:h3` | Heading 3 | — |
| `editor:h4` | Heading 4 | — |
| `editor:h5` | Heading 5 | — |
| `editor:h6` | Heading 6 | — |
| `editor:body` | Body | — |
| `editor:bullet-list` | Bullet list | — |
| `editor:numbered-list` | Numbered list | — |
| `editor:task-list` | Task list | — |
| `editor:quote` | Quote | — |
| `editor:math` | Math | — |
| `editor:comment` | Comment | — |

## Insert

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `editor:insert-date` | Insert current date | — |
| `editor:insert-time` | Insert current time | — |
| `editor:insert-footnote` | Footnote | — |
| `editor:insert-table` | Table | — |
| `editor:insert-callout` | Callout | — |
| `editor:insert-horizontal-rule` | Horizontal rule | — |
| `editor:insert-code-block` | Code block | — |
| `editor:insert-math-block` | Math block | — |

## Pane

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `pane:split-right` | Split Pane Right | `CmdOrCtrl+\` |
| `pane:split-down` | Split Pane Down | `CmdOrCtrl+Shift+\` |
| `pane:close` | Close Pane | `CmdOrCtrl+Alt+W` |
| `pane:focus-left` | Focus Pane to the Left | — |
| `pane:focus-right` | Focus Pane to the Right | — |
| `pane:focus-up` | Focus Pane Above | — |
| `pane:focus-down` | Focus Pane Below | — |

## Workspace

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `dock:toggle-left` | Toggle Left Dock | `CmdOrCtrl+B` (`!editorFocused`); `CmdOrCtrl+Alt+B` |
| `dock:toggle-right` | Toggle Right Dock | `CmdOrCtrl+Alt+R` |
| `dock:toggle-both` | Toggle Both Docks | — |
| `workspace:preset-default` | Workspace: Default layout | — |
| `workspace:preset-writing` | Workspace: Writing layout (distraction-free) | — |
| `workspace:preset-review` | Workspace: Review layout (split + backlinks) | — |
| `workspace:preset-split` | Workspace: Split layout (side-by-side panes) | — |

## Canvas

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `canvas:delete-selection` | Delete Selected Items | — |
| `canvas:group-selection` | Group Selected Items | — |
| `canvas:open-note-picker` | Add Note to Canvas | — |
| `canvas:open-asset-picker` | Add Media to Canvas | — |

## Templates

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `templates:insert` | Insert Template | — |

## Daily notes

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `dailies:open-today` | Open today's daily note | — |

## Periodic notes

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `periodic:open-weekly` | Open weekly note | — |
| `periodic:open-monthly` | Open monthly note | — |
| `periodic:open-quarterly` | Open quarterly note | — |
| `periodic:open-yearly` | Open yearly note | — |
| `periodic:next-note` | Open next periodic note | — |
| `periodic:prev-note` | Open previous periodic note | — |

## Calendar

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `calendar:open-today` | Calendar: Open today's note | — |

## Tasks

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `tasks:create` | Tasks: Create task | — |
| `tasks:edit` | Tasks: Edit task | — |
| `tasks:toggle` | Tasks: Toggle done | `CmdOrCtrl+Enter` (`editorFocused`) |
| `tasks:cycle-status` | Tasks: Cycle status | — |
| `tasks:set-priority` | Tasks: Set priority | — |
| `tasks:set-due-date` | Tasks: Set due date | — |
| `tasks:set-scheduled` | Tasks: Set scheduled date | — |
| `tasks:postpone` | Tasks: Postpone to tomorrow | — |

## Appearance

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `theme:open-picker` | Open theme picker | `CmdOrCtrl+Shift+T` |

## Dock

| Command ID | Name | Default shortcut |
| :--- | :--- | :--- |
| `dock:open-file-explorer` | Open Files view | — |
| `dock:open-search` | Open Search view | — |
| `dock:open-bookmarks` | Open Bookmarks view | — |
| `dock:open-recent-files` | Open Recent files view | — |
| `dock:open-backlinks` | Open Backlinks view | — |
| `dock:open-outgoing-links` | Open Outgoing links view | — |
| `dock:open-tags` | Open Tags view | — |
| `dock:open-calendar` | Open Calendar view | — |
| `dock:open-editor-lens` | Open EditorLens view | — |

---

## Shortcut Coverage Notes

- `tabs:navigate-back` and `tabs:navigate-forward` have an additional non-editor binding that stays active even when the editor is focused (`CmdOrCtrl+Alt+ArrowLeft` / `CmdOrCtrl+Alt+ArrowRight`).
- `editor:external-link` and `editor:select-all-occurrences` share the default chord `CmdOrCtrl+Shift+L` (both scoped to `editorFocused`). Collisions are allowed; resolution is first candidate in registration order after the most-specific `when` pass (see [Keybindings Reference](/docs/reference/keybindings)).
- The canonical required defaults validated at startup are `command-palette:open` → `CmdOrCtrl+P`, `app:new-file` → `CmdOrCtrl+N`, and `app:new-drawing` → `CmdOrCtrl+Shift+D`.
- `Dev` commands have no default shortcuts; `dev:*` and `dev:bench:*` are omitted from production command registration.

