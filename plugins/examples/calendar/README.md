# Basalt Calendar Plugin

First third-party-pluggable leaf: a WASM guest + self-contained web renderer
proving the ADR-058 iframe leaf UI pipeline end to end.

- **Guest** (`src/`, `Cargo.toml`, `manifest.json`): one `.ics` file per
  calendar under `Calendars/`; event CRUD via the
  `basalt.calendar:ui:mutate` channel, snapshots on
  `basalt.calendar:leaf:calendar`. Floating local times, rendered in
  viewer-local time. DST edges are not solved in v1 (`VTIMEZONE` blocks pass
  through verbatim). Recurrence renders at `DTSTART` only — `RRULE` is never
  expanded and never written back altered. UID nonce uses the WASI wall clock
  (`std::time`, no WIT import needed).
- **Renderer** (`ui/`): FullCalendar month/week/day/agenda bundle, built to a
  single inlined `dist/index.html`, mounted by the host in a sandboxed iframe.
  Zero app imports — copy it as the template for any new leaf UI. See
  `ui/README.md` and the authoring guide §4.1.

## Commands

| Command                      | Effect                                              |
| ---------------------------- | --------------------------------------------------- |
| `basalt.calendar:open`       | ensure `Calendars/Personal.ics`, open the leaf      |
| `basalt.calendar:new-calendar` | create `Calendars/<name>.ics` from the first line of `Calendars/_new.txt` (prompt-free: `ui::prompt` traps under the epoch kill-switch) |

## Build & install

```bash
scripts/install-plugin.sh ~/Documents/obsidian plugins/examples/calendar --force
```
