---
title: "Coming from Obsidian"
description: "What opens as-is when you move from Obsidian, what the .obsidian import reads, and what does not run in Basalt."
section: start-here
archetype: guide
order: 3
group: "Start Here"
---
Basalt is an independent project and is not affiliated with, endorsed by, or a
clone of Obsidian. It opens Obsidian vaults as ordinary folders on disk: there
is no conversion step, account, cloud service or sync backend. Deleting Basalt
leaves a normal Markdown folder behind.

## Plain folders, kept plain

- Open the vault folder as-is with **Open Vault**, drag-and-drop on the
  launcher, or a recent entry. Your notes stay plain Markdown files and
  attachments stay regular files.
- Basalt never modifies `.obsidian`. Files in that folder are only read when
  detecting or importing supported settings, bookmarks and CSS snippets.
- Basalt's own state lives under `.basalt/` inside the vault:
  - `.basalt/workspace.redb` — canonical vault state owned by `WorkspaceDb`
    (workspace snapshot, vault settings, view state, bookmarks, tag records,
    snippet enablement, onboarding/import records and compiled theme bundle).
  - `.basalt/hotkeys.json` — hotkey overrides.
  - `.basalt/snippets/` and `.basalt/themes/` — Basalt CSS snippets and theme
    files.
  - `.basalt/plugins/<id>/` — installed Basalt plugins (`manifest.json`,
    `plugin.wasm`, `data.json`).
- Disposable caches (the vault metadata cache and search index) live in the
  app cache directory, not inside the vault. Your vault folder stays your
  notes, assets, `.basalt/` and whatever `.obsidian/` you already had.

## Formats read and written

| Content | Behavior |
| :--- | :--- |
| **Markdown notes** | Plain `.md` files with YAML frontmatter, `#tags`, `[[wikilinks]]` (including aliases) and `![[embeds]]`. |
| **JSON Canvas** | `.canvas` files in JSON Canvas 1.0, read and written bidirectionally with Obsidian Canvas; unknown node types round-trip verbatim. |
| **Obsidian Kanban** | `.kanban.md` boards with frontmatter marker `kanban-plugin: board`, `list` or `table`; columns are headings and cards are Markdown list items, saved back to the same file. |
| **Excalidraw drawings** | `.excalidraw` plain scene JSON and `.excalidraw.md` Obsidian's Markdown wrapper format (frontmatter plus the scene block). |
| **DQL / Dataview fences** | Fenced code blocks tagged `dataview` or `dql` with `TABLE`, `LIST` or `TASK` queries run in Basalt's native Rust DQL engine. |
| **Task query fences** | Fenced `tasks` blocks render interactive task queries. |
| **Bases** | `.base` files open as native Bases leaves with Table, Cards, List and Kanban views, filters, formulas, summaries and grouping. |

Inline code fences tagged `base` are not a built-in Basalt block language; use
a `.base` file. See [Compatibility and limits](/docs/start-here/compatibility-and-limits)
for Bases parity status and other format limits.

## Importing `.obsidian` settings and bookmarks

Basalt reads supported `.obsidian` files without writing back to them. The
settings import and bookmark import are separate.

### Settings import

When you open a vault:

1. If the launcher's **Import Obsidian settings & bookmarks if detected**
   checkbox is checked, Basalt plans and applies a pending settings import
   automatically after the vault opens.
2. Otherwise, after initial indexing settles, the workspace shows an
   **Import Obsidian settings?** toast once the vault has a pending plan. It
   lists the number of app-wide and vault settings ready to apply, any
   conflicts it will keep, the ready keys and the conflicting keys.

The toast offers **Apply settings**, **Not now** and **Don’t ask again for this
vault**:

- **Apply settings** applies the ready values to Basalt's app or vault
  settings.
- **Not now** closes the prompt for the session.
- **Don’t ask again for this vault** stores a dismissal record in
  `WorkspaceDb` so Basalt stops asking for that vault.

You can also run `Import Obsidian Settings` to force a new plan, and
`Revert Obsidian Settings Import` from the command palette. Revert removes only
imported settings that still equal the imported value; any value you changed
after importing is preserved and reported.

Only absent Basalt settings are imported. A value already configured in Basalt
is a **conflict** and is kept; malformed or unsupported values are **skipped**
with a reason. Supported source files are bounded to 1 MiB each and include:

- `app.json` — editor/reading booleans (`readableLineLength`,
  `strictLineBreaks`, `showLineNumber` → `showLineNumbers`, `foldHeading`,
  `autoPairBrackets`, `vimMode`), link format from `useMarkdownLinks`,
  `defaultViewMode`, `tabSize`, new-note location, and attachment folder
  settings decoded from `attachmentFolderPath`.
- `appearance.json` — Obsidian `theme` (`obsidian` → dark, `moonstone` →
  light), accent color, base font size (clamped to 12–24) and font families
  when the named font is installed.
- `daily-notes.json` — daily notes folder, date format and template.
- `templates.json` — template folder.
- `core-plugins.json` — toggles mapped for the native backlinks, canvas,
  command-palette, dailies, graph and templates equivalents.

Recognized files that have **no Basalt equivalent** are skipped and reported:
`community-plugins.json`, `hotkeys.json` and `graph.json`. In particular,
`.obsidian/hotkeys.json` is **not** imported; Basalt saves its own hotkey
overrides to `.basalt/hotkeys.json`.

As a separate read-only translation at vault open, Basalt also reads the
Obsidian **Attachment Management** plugin's
`.obsidian/plugins/attachment-management/data.json` into native attachment
settings when those Basalt settings are not already set.

### Bookmarks import

When Basalt's bookmark store (`WorkspaceDb`) has no bookmark document yet,
loading bookmarks imports `.obsidian/bookmarks.json` once, falling back to
`.basalt/bookmarks.json` if the first file is absent, malformed or unreadable:

- Nested groups and unknown/opaque fields are preserved.
- Paths are validated and normalized to vault-relative paths; invalid entries
  produce warnings rather than silently corrupting the list.
- The source JSON files are left byte-for-byte untouched and Basalt never
  writes bookmarks JSON back.
- After the one-time import, bookmark edits are stored only in `WorkspaceDb`;
  later changes to the legacy JSON are ignored.

## What does not run

- **Obsidian community plugins do not run.** They are arbitrary JavaScript;
  Basalt's plugin system is a separate versioned WIT component model with
  sandboxed `wasm32-wasip2` guests in wasmtime, per-store memory limits and
  capability-declared host functions. Plugins are discovered only under
  `<vault>/.basalt/plugins/<id>/`, and version or capability mismatches fail
  closed. It is safer by construction, but the plugin ecosystem is smaller
  today; example guests live under `apps/plugins/examples/` in the repository.
- **Obsidian themes are not loaded as drop-in themes.** Basalt has its own
  theme system; it can discover and enable CSS snippets from
  `.basalt/snippets/` or `.obsidian/snippets/` (read-only discovery, with the
  enabled list stored in `WorkspaceDb`).
- **Templater's arbitrary JavaScript does not run.** Basalt's native templates
  cover template variables such as `{{title}}`, `{{date}}`, `{{date:format}}`
  and `{{time}}`, a template folder, and daily/periodic-note templates.
- **Dataview's plugin JavaScript does not run.** Basalt evaluates its own
  native DQL for `dataview`/`dql` fences; DataviewJS and full Dataview parity
  are not claimed.
- Obsidian's workspace layout files (`.obsidian/workspace.json`) are not
  imported; Basalt stores its own layout in `WorkspaceDb`.

Next: [First five minutes](/docs/start-here/first-five-minutes),
[Compatibility and limits](/docs/start-here/compatibility-and-limits), and the
[DQL overview](/docs/guides/dql/overview).

