---
sidebar_position: 6
title: Calendar & Daily Notes
description: Two separate surfaces — the Full event Calendar stored in Markdown calendar notes, and the daily-note calendar dock with periodic notes.
---

# Calendar & Daily Notes

Basalt has two related but separate calendar surfaces:

- The **Full event Calendar** is a note view for a Markdown calendar note. It shows Month, Week, Day and Events views with real timed and all-day events, week numbers, drag-and-drop editing, completion and search. This is the analog of Obsidian's community **Calendar** + **Full Calendar** plugin stack.
- The **daily calendar dock** is a compact monthly activity grid in a side dock. It navigates **Daily Notes** (and weekly notes through week numbers); it does not display event notes.

---

## Full event Calendar

A calendar is an ordinary Markdown note with a `calendar-plugin: calendar` marker in frontmatter and one fenced `ics` block holding a `VCALENDAR` document:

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
- Run `Create New Calendar` from the command palette to create an untitled calendar note.
- Unknown ICS lines such as `RRULE`, `ATTENDEE` or `VTIMEZONE` are preserved on round-trip. Basalt does not currently provide a standalone `.ics` file import dialog — events live in the note's fenced block.
- Styling and linked-note metadata use `X-BASALT-COLOR` and `X-BASALT-NOTE` properties.

### Views and navigation

The calendar leaf header has four view tabs and period navigation:

| Control | Action |
| :--- | :--- |
| **Month** | Month grid |
| **Week** | Timed week grid |
| **Day** | Timed single-day grid |
| **Events** | List of upcoming events |
| **Previous / Today / Next** | Move the visible period; **Today** jumps back |
| **Filter** | Search events by title, description, location and linked note |
| **Hide completed** | Hide events marked done |
| **New** | Create an event on the selected date |

Week numbers appear along the left edge. Click a date or drag across a range in the grid to create a new event prefilled with that date or span. Drag and resize existing events directly in the calendar.

### Event fields and done state

The event modal edits:

- **Title**, **Starts** and **Ends** (timed or **All day**)
- **Color** (accent, teal, rose, amber, violet)
- **Priority** (none, high, medium, low)
- **Location**, **Linked note** (with **Open**), and **Description**

Completed events are stored with an ICS `STATUS:COMPLETED` property. In edit mode the modal toggles **Mark done / Mark not done**; the header's **Hide completed** toggle filters them out. Deleting an event removes its `VEVENT` block from the note.

### Keyboard shortcuts

With focus on the calendar leaf:

| Key | Action |
| :--- | :--- |
| `m` / `w` / `d` / `a` | Switch to Month / Week / Day / Events view |
| `ArrowLeft` / `ArrowRight` | Previous / next period |
| `t` | Jump to today |
| `n` | New event |
| `/` | Focus the event filter |
| `h` | Toggle hiding completed events |

---

## Daily notes and the daily calendar dock

The **daily calendar dock** is opened from the command palette with `Open Calendar view` (or the side-dock calendar control). It is a compact monthly grid bound to your daily notes folder:

- Clicking a day opens its daily note, or creates it from your configured filename format and template.
- Dots beneath a day mark days with written content (word count) and days with unfinished tasks.
- Week numbers appear as buttons when enabled; clicking one opens or creates that week's periodic note.
- Previous/next arrows change the displayed month without changing notes.

### Daily notes settings

| Setting | Default | Description |
| :--- | :--- | :--- |
| **Daily Notes Folder** | `Daily` | Directory where new daily notes are stored |
| **Date Format** | `YYYY-MM-DD` | Filename pattern, e.g. `YYYY-MM-DD` or `YYYY/MM/[Daily-]YYYY-MM-DD` |
| **Daily Note Template** | blank | Template note used to seed new daily notes |

Calendar display settings in **Settings → Calendar**:

- **First Day of Week**: `auto` (system locale), Monday or Sunday.
- **Show Week Numbers**: displays week numbers in the daily calendar dock. The Full event Calendar always shows week numbers.

### Periodic notes

Daily, weekly, monthly, quarterly and yearly notes each have their own folder, filename format, optional template and enabled flag. Templates support periodic date placeholders, so the same template expands differently per cadence.

| Command | Action |
| :--- | :--- |
| `Open today's daily note` | Open or create today's daily note |
| `Open weekly note` | Open or create this week's note |
| `Open monthly note` | Open or create this month's note |
| `Open quarterly note` | Open or create this quarter's note |
| `Open yearly note` | Open or create this year's note |
| `Open next periodic note` / `Open previous periodic note` | Step chronologically from the active periodic note |
