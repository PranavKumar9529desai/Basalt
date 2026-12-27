---
title: "File Formats Reference"
description: "Reference for the vault file formats Basalt recognizes, how each is classified, what metadata is extracted, and where Basalt stores its own non-note state."
section: reference
archetype: reference
order: 9
group: "Reference"
---
The format table lives in `crates/basalt-types/src/asset_format.rs` and is generated into `packages/utils/src/asset-formats.generated.ts`.

---

## Leaf Document Formats

| Suffixes | Leaf kind | Surface / capabilities | Behavior |
| :--- | :--- | :--- | :--- |
| `.md`, `.markdown` | `markdown` | In-app; note capabilities (graph, switcher, link suggest, full-text) | Ordinary Markdown note; content may reclassify as drawing/kanban/calendar (below) |
| `.canvas` | `canvas` | In-app; note capabilities | JSON Canvas 1.0 scene |
| `.excalidraw`, `.excalidraw.md`, `.drawing.md` | `drawing` | In-app; note capabilities | Raw Excalidraw JSON or Obsidian Excalidraw hybrid Markdown shell |
| `.kanban`, `.kanban.md` | `kanban` | In-app; note capabilities | Obsidian Kanban board; `.kanban.md` falls back to Markdown unless structurally valid |
| `.calendar.md` | `calendar` | In-app; note capabilities | Markdown calendar note with a fenced ICS `VCALENDAR` block |
| `.base` | `bases` | In-app; switcher + link suggest only (no graph, no full-text) | YAML Bases configuration; see [Bases Syntax](/docs/reference/bases-syntax) |

Compound suffixes are matched **longest-first** (`.excalidraw.md` before `.md`). Classification rules:

- For **`.md`-suffixed files**, content markers decide the document kind:
  1. Drawing (`# Excalidraw Data`, `excalidraw-plugin: parsed`, ` ```compressed-json`, or raw JSON scene with an `elements` array);
  2. Kanban (`kanban-plugin: board|list|table` in frontmatter **and** a structurally valid board);
  3. Calendar (`calendar-plugin: calendar` frontmatter **and** a parseable fenced ICS block);
  4. Otherwise Markdown.
- Thus a plain note named `foo.excalidraw.md` with no drawing markers is still Markdown, and a drawing renamed `carfleet.md` still classifies as a drawing. A malformed kanban/calendar marker block soft-fails to Markdown.
- Non-`.md` extensions are extension-decided: `.canvas` → canvas, `.excalidraw` → drawing, `.kanban` → kanban. `.base` is not a `DocumentKind` but a Bases leaf.
- An unindexed `.md` file has no leaf kind until content is indexed; filename suffixes are not used as a Markdown/drawing guess.

---

## Markdown (`.md`, `.markdown`)

Markdown notes are indexed by the zero-AST metadata scanner (`crates/basalt-parser/src/metadata.rs`) rather than a full Markdown AST.

### Frontmatter

- Strict frontmatter starts at byte 0: `---\n` or `---\r\n` (a leading UTF-8 BOM is permitted; leading whitespace, `--- ` with trailing space, or `----` do not open frontmatter).
- The block closes on a line that is exactly `---` or `...` (with optional `\r`), followed by a newline; an unclosed block or a closer without a trailing newline is not frontmatter.
- YAML is parsed into typed properties: text, list, number, checkbox, date, date-time, link, null. Malformed YAML inside a valid fence is still skipped as the frontmatter block so property text is not re-scanned as body metadata, but contributes no properties or frontmatter links/tags/aliases.
- Frontmatter keys are indexed as first-class properties. Wikilinks, tags, and aliases in frontmatter contribute to graph/backlinks/search. A note without frontmatter behaves as having no properties.

### Links, tags, and headings

- Wikilinks `[[...]]` support aliases, heading subpaths, and block references; embeds `![[...]]` are captured separately. Markdown links to vault notes are recognized as note links. Link targets are deduplicated and sorted.
- Tags use the shared tag boundary rules; tags, links, and aliases from frontmatter and body are deduplicated per note.
- ATX headings (`# ...`) update the current section for later tasks. There is no setext-heading support in the task-section scanner.
- Fenced code blocks (` ``` ` or `~~~`) are skipped as metadata examples. Single-line inline code spans such as `` `#tag` `` are **not** skipped except for specific inline-field backtick handling; avoid expecting inline code to always suppress tags/links.

### Inline fields

Dataview-style inline fields are scanned outside fenced code:

- Forms: bare `key:: value` (rest of line), bracket `[key:: value]`, parenthesized `(key:: value)`.
- List/checkbox prefixes (`- `, `* `, `+ `, `N. `, `[ ] `, `[x] `) and wrapping emphasis/backticks are stripped from keys in bare fields; keys must contain only alphanumerics, spaces, underscores, or hyphens.
- Canonical lookup key lowercases the key and collapses whitespace runs to hyphens (`Due Date` → `due-date`).
- Repeated inline fields for the same key collapse to a list. Frontmatter wins on an exact key collision in page rows.
- Backtick-wrapped `::` segments inside a line are ignored when they look like inline code.

### Tasks

Task lines are recognized with the strict task grammar in [Task Signifiers](/docs/reference/task-signifiers). The scanner skips frontmatter/fences, records line number and nearest heading section, derives nested-task `fully_completed`, and adds task tags to the note's tag set as well as the task's tags. Task metadata is what powers task queries, DQL `TASK`, and task-source Bases.

---

## Canvas (`.canvas`)

`.canvas` stores JSON Canvas v1.0:

- Document fields `nodes` and `edges` (both optional; `{}` is valid).
- Node types: `text` (Markdown text), `file` (vault file path plus optional `subpath` starting with `#`), `link` (URL), `group` (label, background, background style `cover`/`ratio`/`repeat`). Nodes carry `id`, `x`, `y`, `width`, `height`, optional color; array order is z-order (first bottom, last top).
- Edge fields include `fromNode`, `toNode`, optional sides (`top`/`right`/`bottom`/`left`), endpoint shapes (`none`/`arrow`), label, and color.
- Validation rejects duplicate node/edge IDs, dangling edge endpoints, file subpaths not starting with `#`, nested groups, and oversized documents.
- Serialization is compact JSON (no pretty-printing) to stay close to Obsidian's writer.
- Search/canvas text extraction reads non-deleted node `text`, group `label`, file node `file` and `subpath`, link node `url`, and edge `label`; identical lines are deduplicated keeping the first occurrence. Canvas search hits carry the owning node id (edge labels have no node id).

---

## Drawings (`.excalidraw`, `.excalidraw.md`, `.drawing.md`)

A drawing is either raw Excalidraw JSON (`.excalidraw`, content starting with `{` and containing an `elements` array) or the Obsidian Excalidraw hybrid shell in a Markdown-suffixed file.

### Hybrid shell (`.excalidraw.md`, `.drawing.md`)

A hybrid drawing contains:

- Frontmatter with `excalidraw-plugin: parsed`;
- `# Excalidraw Data`;
- Optional `## Text Elements` mirror (one line per text element, usually ending with a `^block-id` which is stripped when extracting text);
- Optional `%%` hidden-zone markers;
- `## Drawing` followed by a fenced scene block:
  - ` ```json ` — plain Excalidraw scene JSON, or
  - ` ```compressed-json ` — Obsidian's LZString-compressed base64 scene (chunked/wrapped; Basalt strips line breaks before decoding).

Parsing:

- Basalt reads both plain and `compressed-json` blocks and validates decompressed JSON; corrupted compressed payloads degrade to an empty scene rather than garbage.
- Scene recognition markers are `# Excalidraw Data`, `excalidraw-plugin: parsed`, or a ` ```compressed-json ` block; a lone `## Drawing` heading does not make a plain Markdown note a drawing.
- For `.md`-suffixed paths, the marker is authoritative (a drawing renamed to `.md` still classifies as drawing through the markers/JSON scene shape).

Writing:

- A new drawing creates a canonical shell with frontmatter, `# Excalidraw Data`, a `## Text Elements` mirror, and a `## Drawing` block.
- Saving an existing hybrid shell updates the `## Drawing` block surgically and preserves the rest of the file byte-for-byte where possible; Basalt always writes a plain `json` fence, not `compressed-json`. Minimal old shells missing the hull sections gain them before the Drawing block.
- If a drawing file has no existing hybrid shell, serialization creates a fresh canonical shell.
- Searchable drawing text comes from the Text Elements mirror plus text elements in scene JSON (non-deleted text elements, split on newlines, deduplicated).

---

## Kanban (`.kanban.md`, `.kanban`)

`.kanban.md` is Obsidian Kanban plugin Markdown; `.kanban` is also recognized as the kanban leaf extension. Classification requires frontmatter `kanban-plugin: board|list|table` **and** a structurally valid parse. Missing/malformed frontmatter or structurally broken boards soft-fail to Markdown.

Supported elements:

- `##`/heading lines become lanes. A trailing `(n)` digits in the heading is parsed as a WIP limit and stripped from the lane title; other parentheses stay in the title.
- `**Complete**` between a lane heading and its first card sets that lane's `should_mark_complete` flag while the text stays in place.
- Cards are checkbox list lines (`-`, `*`, or `+`, checkbox `[c]`, optional one separator space). Card text is stored verbatim as `title_raw`; a trailing ` ^blockid` (alphanumeric/`-`) is parsed as the card block id. Indented continuation lines following a card belong to the card.
- Display-only card metadata is scanned from the first line: classic `@@HH:MM` time, `@YYYY-MM-DD` date, and `#tags` (tags with `/`, `-`, `_`). This metadata never rewrites card text on serialize.
- `***` (thematic break) followed by a `## Archive` heading starts the archive section. Cards and the settings block may follow inside the archive, but a further heading/lane after the archive is a parse error (classification falls back to Markdown).
- A trailing `%% kanban:settings ... %%` block is captured and preserved verbatim.
- Raw/blank/stray lines are retained in position. Parse → serialize is **byte-identical** for all captured content, including frontmatter, headings, settings blocks, stray lines, and final newline presence.

New boards are created with the Obsidian-default shell: frontmatter `kanban-plugin: board` and three empty lanes `To Do (0)`, `In Progress (0)`, `Done (0)`.

---

## Calendar Notes (`.calendar.md`)

A calendar note is Markdown frontmatter plus a fenced `ics` block:

````markdown
---
calendar-plugin: calendar
---

```ics
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:meeting-1
DTSTART:20261207T100000
DTEND:20261207T110000
SUMMARY:Planning
END:VEVENT
END:VCALENDAR
```
````

- Classification requires frontmatter marker `calendar-plugin: calendar` **and** a structurally parseable fenced `VCALENDAR` block; a marker without a usable block soft-fails to Markdown.
- The calendar engine parses a `VEVENT` subset (timed/all-day events, summary, description, location, recurrence/completion fields, unknown lines preserved for round-trip) and serializes back to the Markdown shell. See [Calendar guide](/docs/guides/calendar) for event editing surfaces.
- A standalone `.ics` file is **not** a calendar note document: it is treated as a plain asset with no note/document surface (not graphed or searchable as a note).

---

## Bases Files (`.base`)

A `.base` file is YAML configuration for a Bases view, covered in detail in [Bases Syntax](/docs/reference/bases-syntax). Key format facts:

- It is not a Markdown note and has no `DocumentKind`; it is openable, linkable, and appears in the switcher, but is excluded from the note graph and full-text index.
- Unknown YAML keys and ordering survive config edits; the engine's config patch API edits known fields while preserving the view data bag and unknown keys.

---

## Asset & Non-Leaf Formats

Asset formats are table-driven; unknown extensions default to kind `other` / surface `system` (open with the OS default handler), not an error.

- **In-app assets**: images `.avif`, `.bmp`, `.gif`, `.ico`, `.jfif`, `.jpeg`, `.jpg`, `.png`, `.svg`, `.webp`; audio `.aac`, `.flac`, `.m4a`, `.oga`, `.ogg`, `.opus`, `.wav`; video `.m4v`, `.mkv`, `.mov`, `.mp4`, `.webm`; `.html` (rendered only through a sandboxed widget scheme, never directly as an `asset://` document). Media/page assets have no automatic graph/full-text capability in the format table; `.pdf` additionally has switcher + full-text capability.
- **In-app detection supports**: H.264/AAC media (`mp4`, `mov`, `m4v`, `m4a`, `aac`), Matroska with supported codecs (`mkv`); HEVC-in-MP4 fails to decode; AVI/FLV/WMV/WMA and TIFF/HEIC/JXL have no in-app decoder and use the system handler.
- **Switcher + full-text, system-open documents**: `.pdf` (in-app viewer, switcher/full-text), `.docx`, `.odt`, `.pptx`, `.xlsx` (system-open, switcher/full-text).
- **Recognized OS-handled formats**: for example `.3gp`, `.aif`, `.aiff`, `.avi`, `.csv`, `.doc`, `.flv`, `.heic`, `.heif`, `.jxl`, `.mpeg`, `.mpg`, `.odp`, `.ods`, `.ogv`, `.ppt`, `.rtf`, `.tif`, `.tiff`, `.txt`, `.wma`, `.wmv`, `.xls`.
- Assets still receive links from notes and can appear as rows in a Bases `files` source; asset rows have no frontmatter/tasks.

---

## Basalt Vault & App State Files

| Path | Role |
| :--- | :--- |
| `<vault>/.basalt/workspace.redb` | Canonical redb `WorkspaceDb` for vault state: workspace snapshot v5, vault settings (`vault_settings`), bookmarks, view state, snippets, tags, recovery, onboarding/theme state |
| `<vault>/.basalt/hotkeys.json` | Per-vault hotkey overrides; see [Keybindings Reference](/docs/reference/keybindings) |
| `<vault>/.basalt/plugins/<plugin-id>/manifest.json` | WASM plugin manifest; directory name must equal manifest `id` |
| `<vault>/.basalt/plugins/<plugin-id>/plugin.wasm` | Compiled WASM component (`wasm32-wasip2`) |
| `<vault>/.basalt/plugins/<plugin-id>/data.json` | Optional plugin KV store: JSON object of string values, read-modify-written as a whole file per storage call |
| `<vault>/.basalt/plugins/<plugin-id>/ui/index.html` | Optional bundled leaf UI loaded in a sandboxed iframe; absent means the generic JSON host |
| App data dir `.../com.basalt.desktop/config.json` | App-scoped settings, vault list, last vault, startup/splash state |

Important limits:

- `.basalt/config.json` is **not** the settings store; vault settings live in `workspace.redb` and app settings in the app data `config.json`.
- Legacy `.basalt/*.json` workspace/bookmark files are import/migration inputs only; canonical state is redb and legacy files are not written back.
- Plugin manifest/WIT/capability details are in [Plugin Manifest Reference](/docs/reference/plugin-manifest).

---

## Obsidian Interop

### Settings import (read-only `.obsidian`)

The onboarding Obsidian import flow (exposed by commands `onboarding:import-obsidian` / `Import Obsidian Settings` and `onboarding:revert-obsidian-import` / `Revert Obsidian Settings Import`) reads a bounded allow-list from `<vault>/.obsidian/` without modifying it:

- Supported files (each capped at **1 MiB**): `app.json`, `appearance.json`, `daily-notes.json`, `templates.json`, `core-plugins.json`, `community-plugins.json`, `hotkeys.json`, `graph.json`.
- Symlinks and paths are confined to the vault; unreadable/oversized files are reported as skipped.
- Planning never overwrites existing app/vault settings: a target key already configured is a `Conflict`; invalid/unsupported values are `Skipped` with a reason; only absent keys are `Ready`.
- Applying writes only `Ready` keys to the appropriate app config or redb `vault_settings` and records the applied values in the workspace DB. Reverting removes only values that are still equal to what was imported; user-edited values are preserved. Dismissing suppresses the prompt.
- Imported translations include:
  - `appearance.json`: `theme` (`obsidian`→`dark`, `moonstone`→`light`; other names skipped), normalized hex `accentColor`, `baseFontSize` clamped 12–24 → `fontSize`, first installed font families → interface/text/monospace fonts (uninstalled fonts skipped);
  - `app.json`: editor booleans (`readableLineLength`, `strictLineBreaks`, `showLineNumber`→`showLineNumbers`, `foldHeading`, `autoPairBrackets`, `vimMode`), `useMarkdownLinks`→`newLinkFormat`, `defaultViewMode` (`source`→`live-preview`, `preview`→`reading`), `useTab`/`tabSize`→`tabSize` limited to 2/4/tab, `newFileLocation` (`root`/`current`; folder target skipped), `attachmentFolderPath`→`attachmentFolder`/`attachmentOrganization` (unsafe paths skipped; `$currentFolder/` nesting reported lossy/flat);
  - `daily-notes.json`: folder, format, template → daily note settings;
  - `templates.json`: folder → `templateFolder`;
  - `core-plugins.json`: array of enabled Obsidian plugin IDs mapped for `backlinks`, `canvas`, `command-palette`, `dailies`, `graph`, `templates` into `enabledPlugins`;
  - `community-plugins.json`, `hotkeys.json`, and `graph.json`: recorded as skipped ("no Basalt equivalent"); they are not imported.

### Attachment Management plugin import

At vault open, Basalt reads `.obsidian/plugins/attachment-management/data.json` once (if present, readable, and translation succeeds) and translates its attachment path/name/date/override/exclusion settings into native attachment settings. It skips the import when `attachmentPathTemplate` or `attachmentNameTemplate` is already configured and never modifies the Obsidian plugin file.

### Legacy bookmarks

When the redb bookmark table is empty, Basalt imports legacy bookmarks **once** from `.obsidian/bookmarks.json` first, falling back to `.basalt/bookmarks.json` when the Obsidian file is absent, malformed or unreadable. The source file is preserved untouched; malformed entries produce warnings; if redb already has bookmarks, the legacy files are ignored. Imported bookmark documents keep nested groups and opaque fields.

### Unsupported interop

- Basalt does not write back to `.obsidian/` or legacy `.basalt/*.json` bookmarks/workspace files.
- Obsidian's `community-plugins.json` plugin list, `hotkeys.json`, and `graph.json` are not imported; installed WASM plugins use Basalt's own `.basalt/plugins/<id>/` format and manifest, not Obsidian's plugin format.
- Obsidian `.ics` files are plain assets; calendar events live in `.calendar.md` Markdown notes with an ICS fence.

## Related Reference

- [Task Signifiers](/docs/reference/task-signifiers) — task line grammar inside Markdown.
- [Bases Syntax](/docs/reference/bases-syntax) — `.base` YAML format.
- [Template Variables](/docs/reference/template-variables) — interpolation inside Markdown templates.
- [Plugin Manifest Reference](/docs/reference/plugin-manifest) — `.basalt/plugins/` format and manifest contract.

