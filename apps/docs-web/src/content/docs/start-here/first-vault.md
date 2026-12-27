---
title: "Your first vault"
description: "Create or open an ordinary folder as a Basalt vault, and learn the welcome launcher, recent vaults and drag-and-drop."
section: start-here
archetype: guide
order: 2
group: "Start Here"
---
A Basalt vault is an ordinary folder on disk. Basalt reads and writes Markdown
and supported formats in place; it does not convert the folder or require an
account or cloud sync. Basalt keeps its own vault state in a `.basalt/` folder
inside the vault (for example `.basalt/workspace.redb` and hotkey overrides).

## Launching the app

On launch, Basalt reopens the last vault remembered in app settings when that
folder still exists. If there is no remembered vault, or the remembered folder
is no longer a directory, Basalt shows the welcome launcher.

The launcher offers two primary actions. Shortcut badges show `Cmd` on macOS
and `Ctrl` on Linux and Windows:

| Action | Subtitle | Shortcut |
| :--- | :--- | :--- |
| **Open Vault** | Folder or Obsidian vault | `Cmd/Ctrl+O` |
| **Create New Vault** | Start a fresh local folder | `Cmd/Ctrl+N` |

Those shortcuts work while the launcher is showing, not indexing, and not
typing into an input, dialog or the theme search. The footer shows the app
version and the hint "Drop a folder anywhere".

### Recent vaults

When Basalt knows folders you have opened, the launcher shows a **Recent**
section sorted by most recently opened. Click a row to open it; the first five
rows show `Cmd/Ctrl+1` through `Cmd/Ctrl+5` shortcuts. The remove button
(visible on hover or keyboard focus, labeled `Remove <name> from recent`) only
removes the entry from the recent list; it does not delete the folder.

### Drag-and-drop

Drop a single folder anywhere on the launcher window to open it as a vault.
Dragging files over the window shows the overlay "Drop folder to open as
vault". Dropping more than one item reports "Please drop a single folder to
open as a vault."; dropping something that is not a folder reports "Only a
folder can be opened as a vault." Open and create actions are disabled while a
vault is indexing.

### Open an existing folder

**Open Vault** opens the native folder picker. Choose any folder — including an
existing Obsidian vault with a `.obsidian` folder — and Basalt indexes it in
place and remembers it as recent. Failures and indexing status appear under
the launcher controls.

The launcher also has an **Import Obsidian settings & bookmarks if detected**
checkbox, checked by default, with the note "Read-only — .obsidian is never
modified". When it is checked, opening an existing vault from the launcher
runs and applies the one-time Obsidian settings import after the vault opens,
if there are ready values. The checkbox gates that automatic settings apply;
bookmarks are handled separately by the one-time bookmark import described in
[Coming from Obsidian](/docs/start-here/coming-from-obsidian). If the checkbox is unchecked,
the in-workspace "Import Obsidian settings?" prompt can still be reviewed after
indexing settles.

### Theme picker

**Choose theme** opens a searchable popover ("Search themes") listing bundled
themes. Moving through rows with the pointer or focus, or with the arrow keys,
previews the theme live by switching the document theme attributes; click or
press `Enter` to commit and save the theme, and press `Escape` or close the
popover to revert to the previously committed theme. Inside a workspace,
`Open theme picker` is available from the command palette and on
`Cmd/Ctrl+Shift+T`.

### Create a new vault

**Create New Vault** opens the **Create New Vault** dialog:

- **Vault Name** (placeholder `e.g. Personal Notes`).
- A parent location, prefilled with the system default folder for new vaults
  (the system Documents directory, falling back to the home directory), with a
  folder picker titled "Choose location for new vault".
- A destination preview and a **Create Vault** button (shown as "Creating…"
  while submitting).

The dialog requires a non-empty name and location. A vault name cannot be
longer than 255 characters, contain `/ \ : * ? " < > |` or control characters,
contain `..`, end with a dot or space, or use a Windows reserved device name
(for example `CON`, `NUL`, `COM1` or `LPT1`). The target folder must not already
exist.

On success Basalt creates the folder, writes a starter `Welcome.md` note (with
a short introduction, a note about `[[Wikilinks]]` and the `Ctrl+O` / `Cmd+O`
quick-open hint), and opens the new vault. The dialog's description reads
"Initialize a new local Markdown workspace folder with instant indexing."

## Inside the vault

Once a vault is open, the vault profile footer at the bottom of the left dock
lists known vaults and has a **Change vault…** item; the command palette also
has `Change Vault Location`. Use either to open a different folder.

If the opened vault contains an existing `.obsidian` folder, Basalt finishes
initial indexing and then presents an "Import Obsidian settings?" toast with
**Apply settings**, **Not now** and **Don’t ask again for this vault**. See
[Coming from Obsidian](/docs/start-here/coming-from-obsidian) for what is read, what is
skipped and how to revert an import.

Next: [Coming from Obsidian](/docs/start-here/coming-from-obsidian) and
[First five minutes](/docs/start-here/first-five-minutes).

