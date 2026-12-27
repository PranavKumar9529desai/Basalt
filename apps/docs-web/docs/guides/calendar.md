---
sidebar_position: 10
title: Calendar & Daily Notes
description: Two separate surfaces — the Full event Calendar stored in Markdown calendar notes, and the daily-note calendar dock with periodic notes.
---

# Calendar & Daily Notes

Basalt has two related but separate calendar surfaces:

- The **Full event Calendar** is a native pane view for a Markdown calendar note. It provides Month, Week, Day and Events views with timed and all-day events, week numbers, drag-and-drop editing, completion, search and keyboard shortcuts.
- The **daily calendar dock** is a compact monthly activity grid in the right dock. It opens/creates daily and weekly notes; it does not display event calendars.

---

## Full Event Calendar

A calendar is an ordinary Markdown note with a `calendar-plugin: calendar` marker in frontmatter and one fenced `ics` block containing a `VCALENDAR` document:

````markdown
---
calendar-plugin: calendar
---

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Basalt//Calendar//EN
BEGIN:VEVENT
UID:planning-2026-12-07
DTSTART:20261207T100000
DTEND:20261207T110000
SUMMARY:Constellation planning
DESCRIPTION:Review linked notes and next experiments
LOCATION:Studio
X-BASALT-COLOR:teal
END:VEVENT
END:VCALENDAR
```
````

Because the note stays Markdown:

- Global search indexes event summaries, descriptions and locations, backlinks work, and the calendar participates in normal note management.
- Run **Create New Calendar** (`calendar:new`) to create an untitled calendar note (under `Calendars/` by default).
- Unknown ICS lines and properties such as `RRULE`, `ATTENDEE`, `VTIMEZONE`, `VALARM` and custom properties are preserved when the note is saved. The leaf saves through the document authority with CAS checks; an external change while editing shows a **Keep mine / Reload** conflict banner.
- Styling and linked-note metadata use `X-BASALT-COLOR` and `X-BASALT-NOTE` properties.
- Classification is marker-authoritative: a plain note opens as Markdown even if it contains a fenced `ics` block, and a malformed marker note soft-fails to Markdown instead of discarding content.
- Events are stored with local (floating) times; the calendar does not time-zone-convert timestamps. Events missing a `UID` or `DTSTART` are skipped on parse.

### Views and Navigation

The calendar header has four view tabs and period navigation:

| Control | Action |
| :--- | :--- |
| **Month** | Month grid |
| **Week** | Timed week grid |
| **Day** | Timed single-day grid |
| **Events** | List view for the current period (`listWeek`) |
| **Previous / Today / Next** | Move the visible period; **Today** jumps back |
| **Filter** | Search events by title, description, location and linked note |
| **Done** toggle | Hide events marked done (button aria-label "Hide completed events") |
| **New** | Create an event, prefilled from the current period |

Week numbers are always shown in the Full event Calendar. Click a date cell or drag across a range in the grid to create an event prefilled with that date/range. Drag or resize existing events directly in the calendar; changes are saved to the calendar note.

### Event Fields and Done State

The event modal edits:

- **Title**, **Starts**, **Ends** (native date or date-time inputs depending on **All day**), and **All day**
- **Color**: Accent, Teal, Rose, Amber, Violet
- **Priority**: None, High, Medium, Low
- **Location**
- **Linked note** — in Edit mode a non-empty linked note shows an **Open** button that closes the dialog and opens the note
- **Description**

In Edit mode the modal also shows **Mark done / Mark not done**, **Delete**, and **Save**; in Create mode it shows **Create**. Done toggles the event status between `STATUS:COMPLETED` and `STATUS:CONFIRMED`. Deleting removes that `VEVENT` from the note. The title and required fields are validated by the controls (Create/Save is disabled while the title is blank).

:::note Recurrence and imports
`RRULE` lines are preserved in the file, but the calendar does not expand recurring events into repeated occurrences — only the parsed `VEVENT` instances are displayed. `.ics` files are treated as vault assets; there is no standalone `.ics` file import dialog in the current UI. Create or edit events in a Markdown calendar note instead.
:::

### Keyboard Shortcuts

With focus on the calendar leaf (and no dialog open or text field focused):

| Key | Action |
| :--- | :--- |
| `m` / `w` / `d` / `a` | Switch to Month / Week / Day / Events view |
| `ArrowLeft` / `ArrowRight` | Previous / next period |
| `t` | Jump to today |
| `n` | New event |
| `/` | Focus the event filter |
| `h` | Toggle hiding completed events |

Shortcuts are ignored while the event dialog is open, while typing in an editable target, or when Ctrl/Cmd/Alt is held.

---

## Daily Notes and the Daily Calendar Dock

The **daily calendar dock** opens in the right dock with **Open Calendar view** (`dock:open-calendar`) or the side-dock calendar control. It is a compact monthly grid bound to your daily notes folder:

- Clicking a day opens its daily note, or creates it from the daily notes settings (folder, date format, template).
- Dots beneath a day appear for an existing daily note: green when the note has written content (word count > 0), amber when it has unfinished tasks.
- Week number buttons appear when week numbers are enabled; clicking one opens or creates the weekly note for that week using the weekly periodic-note settings.
- Previous/next arrows change the displayed month without changing notes. The grid refreshes when relevant notes in the daily notes folder change.

### Daily Notes Settings

| Setting | Key | Default | Description |
| :--- | :--- | :--- | :--- |
| **Daily notes folder** | `dailyNotesFolder` | `Daily` | Directory where new daily notes are created |
| **Date format** | `dailyNoteDateFormat` | `YYYY-MM-DD` | Filename pattern (Moment-style tokens; `/` creates subfolders) |
| **Template** | `dailyNoteTemplate` | blank | Template note used to seed new daily notes (name in template folder or vault-relative path) |

### Calendar Display Settings

| Setting | Key | Default | Description |
| :--- | :--- | :--- | :--- |
| **Calendar week starts on** | `calendarWeekStart` | `auto` | `auto` (system locale), Sunday (`0`), Monday (`1`), or Saturday (`6`). Drives week boundaries in the dock grid and weekly template day placeholders |
| **Show week numbers** | `calendarShowWeekNumbers` | `true` | Shows ISO week number buttons in the daily calendar dock. The Full event Calendar always shows week numbers |

### Periodic Notes

Daily, weekly, monthly, quarterly and yearly notes each have their own folder, filename format, optional template and enabled flag. Weekly/monthly/quarterly/yearly defaults:

| Cadence | Enabled key | Folder key / default | Format key / default | Template key |
| :--- | :--- | :--- | :--- | :--- |
| Weekly | `weeklyNotesEnabled` | `weeklyNotesFolder` / `Weekly` | `weeklyNoteFormat` / `gggg-[W]ww` | `weeklyNoteTemplate` |
| Monthly | `monthlyNotesEnabled` | `monthlyNotesFolder` / `Monthly` | `monthlyNoteFormat` / `YYYY-MM` | `monthlyNoteTemplate` |
| Quarterly | `quarterlyNotesEnabled` | `quarterlyNotesFolder` / `Quarterly` | `quarterlyNoteFormat` / `YYYY-[Q]Q` | `quarterlyNoteTemplate` |
| Yearly | `yearlyNotesEnabled` | `yearlyNotesFolder` / `Yearly` | `yearlyNoteFormat` / `YYYY` | `yearlyNoteTemplate` |

Daily and periodic templates support `{{title}}`, `{{date}}`, `{{time}}` and their formatted variants; periodic templates additionally support weekday placeholders `{{monday}}` … `{{sunday}}` resolved relative to the note's anchor date and `calendarWeekStart`. See [Templates](./templates.md#daily-and-periodic-notes) for variable details.

| Command | Action |
| :--- | :--- |
| **Open today's daily note** (`dailies:open-today`) | Open or create today's daily note |
| **Calendar: Open today's note** (`calendar:open-today`) | Same daily-note action, under the Calendar command category |
| **Open weekly note** (`periodic:open-weekly`) | Open or create this week's weekly note |
| **Open monthly note** (`periodic:open-monthly`) | Open or create this month's monthly note |
| **Open quarterly note** (`periodic:open-quarterly`) | Open or create this quarter's quarterly note |
| **Open yearly note** (`periodic:open-yearly`) | Open or create this year's yearly note |
| **Open next periodic note** (`periodic:next-note`) / **Open previous periodic note** (`periodic:prev-note`) | From an active periodic note, jump to the next/previous existing note or step one cadence and create it |

## Related

- [Templates](./templates.md) — template variables, periodic notes and insertion behavior
