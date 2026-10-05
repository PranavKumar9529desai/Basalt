# Calendar feature survey — what users actually expect

> Research note for the core calendar (ADR-059). Scope: the **UX surface of a
> calendar** as offered by mainstream apps, mapped onto Basalt's markdown-native
> core calendar. Sources fetched 2026-09-26: Google Calendar Help, Apple
> Calendar User Guide, Motion feature list, Calendly, Cal.com, Fantastical help
> tree, and the Full Calendar plugin docs tree (obsidian-community and the
> remastered fork). Most vendor pages are JS-rendered; the plugin docs' feature
> index and the vendor navigation trees are the citable surface.

## The baseline every calendar is measured against

| Interaction                                       | Google / Apple / Notion         | Why users expect it                                                   |
| ------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| Click a day -> new event                          | yes                             | Zero-friction capture                                                 |
| **Drag a range -> new event with that start/end** | Google, Apple, Notion           | Fastest timed-event capture; a bare day click forces manual end entry |
| Click event -> edit in modal                      | all                             | Non-destructive; the grid stays live                                  |
| Drag event -> reschedule                          | all                             | Re-plan without opening anything                                      |
| Drag edge -> change duration                      | all                             | Fixing a 30-min meeting that became 2h                                |
| **Mark done / complete**                          | Tasks, Todos, Notion checkboxes | A calendar is a to-do surface, not just a schedule                    |
| **Hide completed**                                | all task-calendars              | Otherwise last quarter fills the grid                                 |
| **Color / category per event**                    | all                             | Visual triage at a glance                                             |
| Keyboard: `T` today, `M/W/D`, arrows, `N` new     | all desktop                     | Muscle memory from Google/Outlook                                     |
| Search / filter inside the calendar               | Motion, Notion                  | Long calendars are unusable unfiltered                                |
| Agenda (list) view                                | all                             | Scanning what is upcoming                                             |
| Recurrence + edit single instance                 | all                             | Meetings repeat                                                       |
| Reminders / notifications                         | all                             | The "don't forget" half                                               |
| Timezones (TZID, conversion)                      | Google, Apple, Fantastical      | Remote work                                                           |
| Link an event to a note                           | Obsidian-class                  | The reason to keep events in your vault                               |
| Undo                                              | Google                          | Trust in destructive edits                                            |
| Availability / booking links                      | Cal.com, Calendly               | Teams, not personal vaults                                            |
| AI auto-scheduling                                | Motion, Reclaim                 | Re-plans tasks into free time                                         |

## Status in Basalt's core calendar

**Shipped** (ADR-059 core plus the UX batch recorded here): create by day
click; create by **drag range**; edit modal (title, start, **end**, all-day,
description); drag to reschedule; resize; delete; **mark done / undo**
(`STATUS:COMPLETED`); **hide completed**; **per-event color**
(`X-BASALT-COLOR`); **filter** (title/description); month/week/day/agenda;
**keyboard** (`T`, `M/W/D/A`, arrows, `N`, `H`, `/`); `calendar:new` command;
explicit `.ics` import.

**Also fixed while researching:** editing any event silently deleted its
`RRULE`/`ATTENDEE`, because the wire model carries no `raw_lines`.
`save_calendar` now re-attaches unknown lines from disk by UID.

**Storage notes:** done rides ICS `STATUS:COMPLETED` (standard, other readers
understand it); color rides `X-BASALT-COLOR` (non-standard on purpose — other
ICS readers ignore it, we round-trip it verbatim).

## Next, in value order (not built)

1. **Recurrence expansion, display-only.** `RRULE` is preserved verbatim but
   not expanded, so a weekly event shows once. Cheapest honest version:
   expand `FREQ=DAILY/WEEKLY/MONTHLY` in the frontend for display, keep the
   single `VEVENT` on disk, and let an explicit override event escape the
   series (the plugin's model).
2. **Link event -> note** (`[[note]]`) — Obsidian-class, cheap, and the
   vault-native answer to "share availability".
3. **Natural-language quick add** ("standup tomorrow 9am") — Motion/Reclaim
   class; a date-time parser in `lib/` feeding `createEvent`, no new
   dependency for the common shapes.
4. **Reminders.** Needs a scheduler plus a notification channel; heavy, so it
   waits for a real need (a leaf-level "nudge me" queue first).
5. **Timezones.** Only matters once calendars cross zones; floating local
   times are correct for a single-person vault.
6. **Undo.** Every mutation goes through `applyMutation`; a small undo stack
   in the hook closes the trust gap on delete.
7. **Multi-calendar / categories.** One note per calendar already; a category
   axis is storage design, not UX polish.

Explicit non-goals for now: booking links, availability sharing, AI
scheduling, CalDAV/Google sync — they need a service, not a local file, and
the vault is local-first.
