---
title: "Template Variables Reference"
description: "Reference for Basalt's template variable expansion (apps/desktop/src/renderer/features/templates/) for both the Templates: Insert command and periodic-note creation."
section: reference
archetype: reference
order: 8
group: "Reference"
---

---

## Standard Template Variables

`expandTemplate` performs a single regex pass over the template text, matching `{{name}}` or `{{name:format}}` with optional whitespace inside the braces (`{{ date }}`, `{{date: YYYY/MM}}`).

| Variable | Expansion |
| :--- | :--- |
| `{{title}}` | Active note title; a `:format` argument is ignored |
| `{{date}}` | Current date using context date format, default `YYYY-MM-DD` |
| `{{date:FORMAT}}` | Current date using the explicit format |
| `{{time}}` | Current local time using context time format, default `HH:mm` |
| `{{time:FORMAT}}` | Current local time using the explicit format |

Behavior and limits:

- `{{title}}` during `Templates: Insert` resolves from the active editor's first line when it is a `# H1` heading; if there is no H1 (or no editor), it resolves to `"Untitled"`. It does not use the filename.
- For periodic notes, `{{title}}` is the formatted note filename stem (for example `2026-09-07`).
- Template expansion is one pass; expanded values are not recursively expanded.
- Unknown variables and plain text are left unchanged. `{{title:...}}` ignores the format argument.
- `{{date:FORMAT}}` / `{{time:FORMAT}}` formats use the supported token subset below, in the local timezone.
- There is no JavaScript execution, Templater-style script evaluation, conditionals, or arbitrary expression support.

---

## Inserting a Template into a Note

`Templates: Insert` (`templates:insert`):

1. Requires an active Markdown editor; if none is available the command stays silent.
2. Reads the selected template, expands `{{title}}`, `{{date}}`, and `{{time}}` using `now = new Date()`, and records the template in recents.
3. Splits a leading YAML frontmatter block from the expanded body.
4. Inserts the result relative to the cursor:
   - **Template has leading frontmatter, note has no strict frontmatter opener, and cursor is after byte 0:** inserts the frontmatter block at byte 0 followed by a blank line, then inserts the body at the cursor (adjusted for the hoisted block).
   - **Template has leading frontmatter and note already has frontmatter:** inserts only the template body at the cursor (the template's frontmatter is not merged).
   - **No template frontmatter:** inserts the entire expanded text at the cursor.

Frontmatter is recognized only at the very start of the document (`---\n` or `---\r\n`, optionally after a BOM; closing fence `---` or `...` on its own line), which is why a template's frontmatter is hoisted to the top rather than inserted as literal text at the cursor.

---

## Periodic Note Variables

Periodic notes (`openPeriodicNoteAt`) use `expandPeriodicTemplate`, which supports all standard variables plus relative day-of-week variables in the anchor week:

| Variable | Expansion |
| :--- | :--- |
| `{{title}}` | Formatted filename stem (or explicit context title) |
| `{{date}}` / `{{date:FORMAT}}` | Anchor date (default `YYYY-MM-DD`) |
| `{{time}}` / `{{time:FORMAT}}` | Anchor time (default `HH:mm`) |
| `{{sunday}}` … `{{saturday}}` | Date of that weekday in the anchor's week (default `YYYY-MM-DD`; accepts `:FORMAT`) |

Details:

- Day names are case-insensitive (`{{Monday}}`, `{{monday}}`, `{{MONDAY}}` all work) and accept an optional `:format`.
- Day variables resolve relative to the anchor date's week using the resolved `weekStartDay`. It comes from vault setting `calendarWeekStart` (`auto` resolved from the OS locale, otherwise an explicit day number; default Monday = 1 when unresolved).
- The anchor date/time is the date being opened/created (for `today` commands, current local time); time formatted from the anchor uses its local hours/minutes/seconds.
- Standard insertion templates do **not** support `{{sunday}}`…`{{saturday}}`; those are only expanded by the periodic template path.

### Periodic filename defaults

| Periodicity | Default filename format | Settings keys |
| :--- | :--- | :--- |
| Daily | `YYYY-MM-DD` | `dailyNotesFolder`, `dailyNoteDateFormat`, `dailyNoteTemplate` |
| Weekly | `gggg-[W]ww` | `weeklyNotesEnabled`, `weeklyNotesFolder`, `weeklyNoteFormat`, `weeklyNoteTemplate` |
| Monthly | `YYYY-MM` | `monthlyNotesEnabled`, `monthlyNotesFolder`, `monthlyNoteFormat`, `monthlyNoteTemplate` |
| Quarterly | `YYYY-[Q]Q` | `quarterlyNotesEnabled`, `quarterlyNotesFolder`, `quarterlyNoteFormat`, `quarterlyNoteTemplate` |
| Yearly | `YYYY` | `yearlyNotesEnabled`, `yearlyNotesFolder`, `yearlyNoteFormat`, `yearlyNoteTemplate` |

Missing periodic templates are read leniently: if the template path cannot be read, Basalt logs a warning and creates a blank note instead of failing note creation. `dailyNotesFolder`/`dailyNoteDateFormat` also drive daily-note creation; periodic note next/previous navigation finds existing notes matching the configured format, falling back to stepping one cadence when no existing neighbor exists.

---

## Date Format Tokens

Supported tokens (longest-first matching; case-sensitive):

| Token | Output |
| :--- | :--- |
| `[literal]` | Literal text with brackets removed (Moment-style escaping) |
| `YYYY`, `YY` | Local calendar year, 4-digit / 2-digit |
| `gggg`, `gg`, `GGGG`, `GG` | ISO week-year, 4-digit / 2-digit (`gg`/`GG` equivalent here) |
| `ww`, `w`, `WW`, `W` | ISO week number, zero-padded 2-digit / unpadded (`ww`/`WW` equivalent here) |
| `Q` | Quarter `1`–`4` |
| `MMMM`, `MMM` | Full / short English month name |
| `MM`, `M` | Month number, zero-padded / unpadded |
| `DD`, `D` | Day of month, zero-padded / unpadded |
| `dddd`, `ddd` | Full / short English weekday name |
| `dd`, `d` | JavaScript day-of-week number, Sunday = `0` (`dd` zero-padded) |
| `HH`, `H` | 24-hour clock, zero-padded / unpadded |
| `hh`, `h` | 12-hour clock, zero-padded / unpadded (`12` at midnight/noon) |
| `mm`, `m` | Minutes, zero-padded / unpadded |
| `ss`, `s` | Seconds, zero-padded / unpadded |
| `A`, `a` | `AM`/`PM` or `am`/`pm` |

Notes and limits:

- Tokens are matched greedy/longest-first so `YYYY` beats `YY`, `MMMM` beats `MM`, `DD` beats `D`, etc.
- Unknown characters pass through unchanged; surrounding unrecognized text in a format string is preserved.
- Dates are rendered in local time (`Date` getters), not UTC.
- Only the listed tokens are implemented. Moment tokens outside this set (for example `Do`, `SSS`, `Z`, `x`) are not interpreted as ordinal/zone/fractional-second formats; they pass through literally.
- `MMMM D` works (for example `September 7`); `MMMM Do` is **not** an ordinal format and will pass through the literal `o` after the day number.

---

## Template Discovery & Path Resolution

- `list_templates` returns top-level `.md` files immediately inside the configured `templateFolder` (default `Templates`), sorted by filename. Nested subfolders are not enumerated. A missing folder returns an empty list.
- `read_template` accepts:
  - A bare name (no `/` or `\`): resolved inside `templateFolder`; extensionless names fall back to `.md`.
  - A name containing `/` or `\`: resolved vault-relative from the vault root; extensionless names fall back to `.md`.
- Template names are trimmed; empty names, empty path segments, `..` segments, absolute paths, and paths that canonicalize outside the vault are rejected. The resolved target must be a file.
- Daily/periodic `template` settings can store either a bare template-folder name or a vault-relative path (as Obsidian's daily-notes `template` value is imported). Obsidian stores the path without `.md`; the extensionless fallback handles that.

## Related Reference

- [Settings Reference](/docs/reference/settings) — template folder and periodic-note settings keys/defaults.
- [File Formats Reference](/docs/reference/file-formats) — Markdown frontmatter and file layout consumed by templates.

