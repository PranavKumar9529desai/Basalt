# Basalt Calendar Plugin

Month-view calendar as a WASM guest + custom leaf (`calendar`, `.ics`).

- One `.ics` file per calendar under `Calendars/`; event CRUD via the
  `basalt.calendar:ui:mutate` channel, snapshots on
  `basalt.calendar:leaf:calendar`.
- Floating local times, rendered in viewer-local time. DST edges are not
  solved in v1: an event created in one DST regime keeps its floating wall
  time when the regime changes (`VTIMEZONE` blocks pass through verbatim).
- Recurrence renders at `DTSTART` only — `RRULE` is never expanded and never
  written back altered.
- UID nonce uses the WASI wall clock (`std::time`, no WIT import needed).

## Commands

| Command                      | Effect                                              |
| ---------------------------- | --------------------------------------------------- |
| `basalt.calendar:open`       | ensure `Calendars/Personal.ics`, open the leaf      |
| `basalt.calendar:new-calendar` | create `Calendars/<name>.ics` from the first line of `Calendars/_new.txt` (prompt-free: `ui::prompt` traps under the epoch kill-switch) |

## Build & install

```bash
scripts/install-plugin.sh ~/Documents/obsidian plugins/examples/calendar --force
```
