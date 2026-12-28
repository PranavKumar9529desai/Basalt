---
title: "Settings Reference"
description: "Reference for all 85 keys in Basalt's canonical settings schema, with types, defaults, descriptions, scope and persistence details."
section: reference
archetype: reference
order: 3
group: "Reference"
---
Reference for all 85 keys in Basalt's canonical settings schema (`crates/basalt-types/src/settings.rs`, generated into `packages/platform/src/generated/settings-schema.generated.ts`). Keys use the exact camelCase spellings below; there are no dotted keys such as `tasks.globalFilter`.


## Persistence & Scope

Every key has one declared scope:

- **App scope (15 keys)** is stored in the application data directory's `config.json` (under `com.basalt.desktop`; the platform-specific `dirs::data_dir()` location), alongside app bootstrap data such as the vault list and last vault.
- **Vault scope (70 keys)** is stored in the vault's redb database: `.basalt/workspace.redb`, in its `vault_settings` table.
- `.basalt/config.json` is **not** the canonical settings store.
- `set_setting` rejects any key not declared in the schema (`unknown setting: <key>`). Unknown values are normalized/validated by the settings layer.
- Effective value resolution is schema defaults, then app-tier setting, then vault-tier setting.

The UI groups below follow the settings sections; the `Scope` column is authoritative. "JSON" defaults appear in the schema as objects/arrays rather than strings.


## General & Updates (App)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `autoCheckUpdates` | boolean | `true` | Check GitHub Releases for new Basalt versions in the background after startup. |
| `earlyAccess` | boolean | `false` | Auto-update to early-access builds. |
| `language` | string | `"en"` | Display language code (currently English UI option). |
| `gpuPreference` | string | `"auto"` | GPU selection preference (`auto`, `discrete`). |


## Appearance (App)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `theme` | string | `"dark"` | Active theme ID (dark/light themes and installed theme IDs). |
| `themeTransitionShape` | string | `"circle"` | Mask shape for the theme-switch transition. |
| `themeContrast` | string | `"0"` | Text contrast adjustment; UI values include `"-0.5"`, `"0"`, `"0.5"`, `"1"`. |
| `writingVoice` | string | `"modern"` | Prose typography pairing (`modern`, `editorial`, `drafting`). |
| `accentColor` | string | `""` | Accent color override; empty uses the theme default. |
| `fontFamily` | string | `""` | Interface font family; empty uses the default theme font. |
| `textFontFamily` | string | `""` | Note prose/reading-view font; empty uses the active writing voice. |
| `monospaceFontFamily` | string | `""` | Code/monospace font; empty uses the theme monospace stack. |
| `fontSize` | number | `14` | Base interface font size in pixels. |
| `editorFontSize` | number | `16` | Note editor font size in pixels. |
| `zoomLevel` | number | `100` | Whole-interface zoom percentage. |


## Editor (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `defaultViewMode` | string | `"live-preview"` | Initial view mode for new tabs (`live-preview` or `reading`). |
| `readableLineLength` | boolean | `true` | Constrain/center prose line width. |
| `strictLineBreaks` | boolean | `false` | Require two trailing spaces for a paragraph break inside a block. |
| `showLineNumbers` | boolean | `false` | Show editor gutter line numbers. |
| `foldHeading` | boolean | `true` | Allow folding sections under Markdown headings. |
| `foldIndent` | boolean | `true` | Allow folding indented blocks and lists. |
| `autoPairBrackets` | boolean | `true` | Auto-close brackets, quotes, and Markdown formatting pairs. |
| `showFloatingToolbar` | boolean | `false` | Show a floating formatting toolbar when selecting text with the mouse. |
| `showInsertPlaceholder` | boolean | `false` | Show the `/` block-insert hint on focused empty Live Preview lines. |
| `spellcheck` | boolean | `true` | Highlight misspelled words in the editor and note title. |
| `spellcheckLanguages` | JSON array | `[]` | Spellcheck languages; empty uses the OS locale. Hidden on macOS. |
| `tabSize` | string | `"2"` | Indent width: `"2"`, `"4"`, or `"tab"`. |
| `vimMode` | boolean | `false` | Enable modal Vim keybindings. |
| `lintTrailingWhitespace` | boolean | `false` | Strip trailing whitespace on save (preserving two-space hard breaks). |
| `lintCollapseBlankLines` | boolean | `false` | Collapse multiple blank lines on save (preserves fenced code). |
| `lintHeadingSpacing` | boolean | `false` | Ensure a blank line before/after headings on save. |
| `lintListMarkers` | boolean | `false` | Convert `*`/`+` bullets to `-` on save. |
| `lintYamlSort` | boolean | `false` | Sort top-level YAML frontmatter keys alphabetically on save. |


## Files, Links & Paste (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `defaultNoteLocation` | string | `"vault-root"` | Where new notes are created (`vault-root`, `same-folder`, `specified-folder`). |
| `newLinkFormat` | string | `"wikilink"` | Default internal link format (`wikilink` or `markdown`). |
| `autoUpdateLinks` | boolean | `true` | Update links in other notes when a note is renamed or moved. |
| `defaultPasteMode` | string | `"smart"` | Rich clipboard paste mode (`smart`, `keep-formatting`, `plain-text`). |
| `pastedUrlMode` | string | `"smart"` | When pasting a URL over selected text turns it into a link (`always`, `smart`, `never`). |
| `pasteMediaFetch` | string | `"all"` | Save linked paste images into the attachment folder (`all`, `ai-only`, `off`). |
| `pasteShowProvenance` | boolean | `true` | Label the paste chooser with detected content source. |
| `fileSortOrder` | string | `"name-asc"` | File explorer sort order: `name-asc`, `name-desc`, `mtime-desc`, `mtime-asc`, `ctime-desc`, `ctime-asc`. |
| `autoRevealActiveFile` | boolean | `false` | Reveal and expand the active file in the file explorer. |
| `mermaidVaultTrust` | boolean | `false` | Allow security-sensitive Mermaid directives in this vault. |
| `fileAssociations` | JSON object | `{}` | Pattern-to-view overrides for file types (for example `*.excalidraw.md` → `note`). Hidden/manual JSON edit. |


## Attachments (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `attachmentFolder` | string | `"_attachments"` | Default attachment folder; ignored when an attachment path template is set. |
| `attachmentOrganization` | string | `"flat"` | Sub-folder layout: `flat`, `by_note`, `by_date`, `by_type`, `vault_root`, `same_folder`, or `subfolder`. Ignored when a path template is set. |
| `attachmentNaming` | string | `"{original_name}"` | Fallback attachment name template when no explicit name template is set (options like `{original_name}`, `{note_name}-{n}`, `{date}-{original_name}`). |
| `attachmentPathTemplate` | string | `""` | Vault-relative path template for new attachments; tokens include `${notepath}`, `${notename}`, `${parent}`, `${originalname}`, `${date}`, `${date:FORMAT}`, `${md5}`, `${extension}`, `${filetype}`, `${attachmentfolder}`. |
| `attachmentNameTemplate` | string | `""` | Attachment file-name template (without extension) using the same tokens; collisions get `-1`, `-2` suffixes. |
| `attachmentDateFormat` | string | `"YYYYMMDD"` | Date format used for bare `${date}` template tokens. |
| `attachmentOverrides` | JSON object | `{}` | Per-note/per-folder path/name/date template overrides keyed by vault-relative path. Hidden/manual edit. |
| `attachmentExcludePaths` | JSON array | `[]` | Folder prefixes whose notes always use the global attachment templates. Hidden/manual edit. |
| `attachmentExcludeExtensions` | JSON array | `[]` | Lowercase extensions without dot that keep their original file name. Hidden/manual edit. |
| `renameAttachmentsWithNote` | boolean | `true` | Rename attachments when their parent note is renamed or moved. |


## Templates (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `templateFolder` | string | `"Templates"` | Vault-relative folder containing template Markdown notes. |

See [Template Variables Reference](/docs/reference/template-variables) for variable expansion and date format tokens.


## Daily & Periodic Notes (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `dailyNotesFolder` | string | `"Daily"` | Folder where daily notes are created. |
| `dailyNoteDateFormat` | string | `"YYYY-MM-DD"` | Daily note filename pattern; `/` creates subfolders. |
| `dailyNoteTemplate` | string | `""` | Template applied to new daily notes: a template-folder name or vault-relative path; empty creates a blank note. |
| `calendarWeekStart` | string | `"auto"` | First day of the week in the calendar (`auto` follows locale; `0` Sunday … `6` Saturday). |
| `calendarShowWeekNumbers` | boolean | `true` | Show ISO week numbers in the calendar sidebar. |
| `weeklyNotesEnabled` | boolean | `true` | Enable weekly note creation/navigation. |
| `weeklyNotesFolder` | string | `"Weekly"` | Weekly notes folder. |
| `weeklyNoteFormat` | string | `"gggg-[W]ww"` | Weekly filename pattern (ISO week-year/week). |
| `weeklyNoteTemplate` | string | `""` | Template applied to new weekly notes. |
| `monthlyNotesEnabled` | boolean | `true` | Enable monthly note creation/navigation. |
| `monthlyNotesFolder` | string | `"Monthly"` | Monthly notes folder. |
| `monthlyNoteFormat` | string | `"YYYY-MM"` | Monthly filename pattern. |
| `monthlyNoteTemplate` | string | `""` | Template applied to new monthly notes. |
| `quarterlyNotesEnabled` | boolean | `true` | Enable quarterly note creation/navigation. |
| `quarterlyNotesFolder` | string | `"Quarterly"` | Quarterly notes folder. |
| `quarterlyNoteFormat` | string | `"YYYY-[Q]Q"` | Quarterly filename pattern. |
| `quarterlyNoteTemplate` | string | `""` | Template applied to new quarterly notes. |
| `yearlyNotesEnabled` | boolean | `true` | Enable yearly note creation/navigation. |
| `yearlyNotesFolder` | string | `"Yearly"` | Yearly notes folder. |
| `yearlyNoteFormat` | string | `"YYYY"` | Yearly filename pattern. |
| `yearlyNoteTemplate` | string | `""` | Template applied to new yearly notes. |


## Tasks (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `tasksGlobalFilter` | string | `""` | Setting exists in the schema and Tasks settings UI, but the current task index/query engine does **not** read or enforce it. Treat as stored-only/reserved. |
| `tasksDefaultPriority` | string | `"none"` | Default priority for newly created tasks (`none`, `highest`, `high`, `medium`, `low`, `lowest`; `none` omits the signifier). |
| `tasksDoneDateAutoAdd` | boolean | `true` | Stamp `✅ YYYY-MM-DD` when a task is marked done. |
| `tasksCancelledDateAutoAdd` | boolean | `true` | Stamp `❌ YYYY-MM-DD` when a task is cancelled. |
| `tasksCreatedDateAutoAdd` | boolean | `false` | Stamp `➕ YYYY-MM-DD` when creating a new task. |
| `tasksStatusSequence` | string | `"in_progress,done"` | Comma-separated status cycle sequence; UI presets are `"in_progress,done"` and `"done"`. This is a string, not an array. |
| `tasksNewTaskPosition` | string | `"above"` | Where the create-task command inserts relative to the cursor (`above` or `below`). |
| `tasksRemoveScheduledOnRecurrence` | boolean | `false` | Clear `⏳` scheduled date on the next recurring instance. |


## Core Plugins (Vault)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `enabledPlugins` | JSON object | `{}` | Per-core-plugin boolean enabled flags (for example `backlinks`, `canvas`, `command-palette`, `dailies`, `graph`, `templates`). Absent = enabled. Managed from the Core plugins manager. This is separate from installed WASM community plugin enable/disable state. |


## Notes & Limits

- Old guides or scripts may mention `tasks.boardColumns`, `tasks.globalFilter`, `tasks.statusSequence`, or `.basalt/config.json`; those are not part of the canonical schema. Use the exact keys and storage locations above.
- Settings search and UI labels are declarative specs; hidden keys (`fileAssociations`, attachment overrides/exclusions, `enabledPlugins`, `spellcheckLanguages` on macOS) are editable only through their dedicated UI or hand-edited structured values.
- Import from Obsidian is a separate onboarding flow and only writes absent keys; see [File Formats Reference](/docs/reference/file-formats#obsidian-interop).
