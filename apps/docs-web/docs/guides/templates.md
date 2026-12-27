---
sidebar_position: 9
---

# Templates

Templates let you insert pre-written snippets, structured frontmatter, or complete note layouts into notes. They are also used to seed new daily and periodic notes.

## Configuring the Template Folder

By default Basalt looks for templates in the `Templates/` folder at your vault root. Change it with the `templateFolder` setting in **Settings → Templates → Template folder**.

- Every Markdown (`.md`) file directly inside the template folder becomes insertable. Subfolders are not scanned for the picker.
- A missing template folder is treated as empty (the picker shows no templates).
- Template reads are restricted to files inside the vault.

## Dynamic Variables

Generic template insertion expands `{{title}}`, `{{date}}` and `{{time}}` (whitespace inside the braces is allowed, e.g. `{{ date }}`):

| Variable | Output example | Description |
| :--- | :--- | :--- |
| `{{title}}` | `Sprint Retrospective` | Title from the first H1 heading (`# ...`) on the first line of the active note; `Untitled` if absent |
| `{{date}}` | `2026-10-03` | Current local date, default format `YYYY-MM-DD` |
| `{{date:format}}` | `Oct 03, 2026` | Current local date formatted with the tokens below |
| `{{time}}` | `14:35` | Current local time, default format `HH:mm` |
| `{{time:format}}` | `02:35 PM` | Current local time formatted with the tokens below |

Format overrides apply to `date` and `time`; `{{title:...}}` ignores a format suffix. Unknown placeholders are left as literal text.

### Date Format Tokens

Templates use a Moment-style subset in local time:

`YYYY YY` years, `MMMM MMM MM M` months, `DD D` day of month, `dddd ddd dd d` weekday, `HH H hh h mm m ss s` time, `A a` meridiem, plus `gggg gg GGGG GG` ISO week-year, `ww w WW W` ISO week, and `Q` quarter.

Wrap literal text in square brackets, Moment-style: `YYYY[Q]Q` renders `2026Q4`. Unknown tokens pass through as written — for example ordinal `Do` is **not** supported; use `D` (`MMMM D, YYYY`).

### Example Template: Meeting Note

Create `Templates/Meeting.md`:

```markdown
---
date: {{date}}
attendees: []
tags:
  - meeting
---

# {{title}} — {{date:MMMM D, YYYY}}

## Agenda

- [ ]

## Notes

## Action Items

- [ ] Follow up {{date}}
```

---

## Inserting Templates

1. Place your cursor where you want the content in an open Markdown note.
2. Open the command palette (`Ctrl+P` / `Cmd+P`) and run **Insert Template** (`templates:insert`).
3. Search for the template in the picker step and select it (recently used templates are recorded and shown as **Recent**). The expanded content is inserted at the cursor.

Insertion details:

- If the template has YAML frontmatter and the note does **not** have frontmatter yet (and the cursor is not at position 0), the frontmatter block is inserted at the top of the note and the template body is inserted at the cursor.
- If the note already has frontmatter, the template's frontmatter is skipped and only its body is inserted at the cursor.
- If the template has no frontmatter, the entire expanded template is inserted at the cursor.
- If there is no active Markdown editor, the command does nothing.
- The editor document is the single writer, so the insertion is a normal undoable edit that autosaves with the note.

## Daily and Periodic Notes

New daily and periodic notes can be seeded from templates configured in Settings:

| Setting | Key | Default |
| :--- | :--- | :--- |
| Template folder | `templateFolder` | `Templates` |
| Daily notes folder | `dailyNotesFolder` | `Daily` |
| Daily date format | `dailyNoteDateFormat` | `YYYY-MM-DD` |
| Daily note template | `dailyNoteTemplate` | blank |
| Weekly folder / format / template | `weeklyNotesFolder` / `weeklyNoteFormat` / `weeklyNoteTemplate` | `Weekly` / `gggg-[W]ww` / blank |
| Monthly folder / format / template | `monthlyNotesFolder` / `monthlyNoteFormat` / `monthlyNoteTemplate` | `Monthly` / `YYYY-MM` / blank |
| Quarterly folder / format / template | `quarterlyNotesFolder` / `quarterlyNoteFormat` / `quarterlyNoteTemplate` | `Quarterly` / `YYYY-[Q]Q` / blank |
| Yearly folder / format / template | `yearlyNotesFolder` / `yearlyNoteFormat` / `yearlyNoteTemplate` | `Yearly` / `YYYY` / blank |
| Periodic enable flags | `weeklyNotesEnabled` / `monthlyNotesEnabled` / `quarterlyNotesEnabled` / `yearlyNotesEnabled` | `true` |

Daily, weekly, monthly, quarterly and yearly notes each open or create via the **Open today's daily note** and periodic note commands. See [Calendar & Daily Notes](./calendar.md#periodic-notes) for the command list and calendar dock.

### Periodic Template Variables

Periodic note templates (daily and all periodic cadences) expand the standard `{{title}}`, `{{date}}`, `{{time}}` variables against the note's anchor date, plus weekday placeholders:

```markdown
# Week {{date:gggg-[W]ww}}

- [ ] Monday — {{monday:YYYY-MM-DD}}
- [ ] Sunday — {{sunday:YYYY-MM-DD}}
```

- Weekday names `{{sunday}}` through `{{saturday}}` are case-insensitive and accept an optional `:format` override.
- Each weekday resolves to that day in the week containing the anchor note date, respecting the `calendarWeekStart` setting.
- `{{title}}` is the note's filename stem (for example `2026-W41`).
- Unknown placeholders are left literal. If the configured template cannot be read, the new note is created blank instead of failing.

:::note Manual insertion vs periodic expansion
The generic **Insert Template** command expands only `{{title}}`, `{{date}}` and `{{time}}`; weekday placeholders such as `{{monday}}` are expanded only when creating daily/periodic notes from a periodic template.
:::

## Related

- [Calendar & Daily Notes](./calendar.md) — the calendar surfaces, daily dock and periodic note settings
- [Settings Reference](../reference/settings.md) — general settings catalog
