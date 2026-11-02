# T2: Periodic Notes — 5-Period Cadence, Week-Gutter Trigger & Chronological Traversal

Part of #31

- **Type**: task
- **Status**: closed (completed in `Basalt-wt4` on `feat/obsidian-parity-periodic`, commits `eee834ee` + `d5146954` — DO NOT TOUCH in `Basalt-wt3`)
- **Blocked by**: none

## Question

Bring Basalt from daily-notes-only to full `liamcain/obsidian-periodic-notes` parity (777K downloads): weekly, monthly, quarterly, yearly notes with per-period folder/format/template, day-of-week template variables, next/previous chronological navigation, and a calendar week-number gutter.

## Context

**Upstream behavior.** Periodic Notes extends daily notes into 5 granularities (daily/weekly/monthly/quarterly/yearly), each with independent Folder + Template + Format settings. Weekly format defaults to `gggg-[W]ww`; weekly templates support per-day tags (`{{sunday:YYYY-MM-DD}}` … `{{saturday:YYYY-MM-DD}}`); commands exist for Open/Next/Previous per period (next/prev skip missing files chronologically); the Calendar plugin's week-number column opens the weekly note.

**Basalt reality (verified 2026-10-12).** Only Daily Notes exist:
- Rust `open_daily_note` (`crates/basalt-napi/src/commands/dailies/mod.rs`) is ALREADY generic — takes `(parent, name, content)`, resolves path, creates-if-missing. No date logic inside; zero backend changes needed.
- TS `openDailyNoteAt` (`apps/desktop/src/renderer/shared/useCalendar.ts`) reads `dailyNotesFolder` / `dailyNoteDateFormat` / `dailyNoteTemplate`, renders filename via `formatDate`, expands `{{title}}/{{date}}/{{time}}` only (`features/templates/lib/expand-template.ts` regex).
- Settings specs live in `features/settings/lib/specs/dailies.ts`. No weekly/monthly/quarterly/yearly keys.
- `CalendarView.tsx` (`features/calendar/components/`) has month grid + word-count/unfinished-task dots, NO week-number column.

## Architecture — new files, not bloat

Do NOT bolt 5 periods onto `useCalendar.ts`. Create a `features/templates/periodic/` sub-package + one shared hook:

```
apps/desktop/src/renderer/features/templates/periodic/
  types.ts        # Periodicity = "daily"|"weekly"|"monthly"|"quarterly"|"yearly"; PeriodicConfig; PeriodicContext
  expand.ts       # expandPeriodicTemplate(): date/time/title + sunday..saturday offsets from anchor
  step.ts         # stepDate(date, period, ±1) — day / ±7d / month / quarter / year
apps/desktop/src/renderer/shared/
  usePeriodicNotes.ts  # openPeriodicNoteAt(period, date) — generalizes openDailyNoteAt; reuses open_daily_note IPC
apps/desktop/src/renderer/features/settings/lib/specs/
  periodicNotes.ts     # NEW: weekly*/monthly*/quarterly*/yearly* folder+format+template keys
```

Rust backend untouched (`open_or_create_note_impl` already accepts arbitrary parent/name/content).

## What exactly needs to be done

- [ ] `Periodicity` union + `PeriodicConfig { enabled, folder, format, template }` + `PeriodicContext { period, anchorDate, title }`.
- [ ] `expandPeriodicTemplate()`: extend variable regex with `sunday..saturday`; each resolves as anchor-date ± day-offset rendered in the given format; keep `{{title}}/{{date}}/{{time}}` behavior identical.
- [ ] `stepDate()`: daily ±1d, weekly ±7d, monthly ±1mo, quarterly ±3mo, yearly ±1yr (use date-fns or existing `formatDate` infra — no new date dep if avoidable).
- [ ] `openPeriodicNoteAt(period, date)`: read per-period settings, render filename, expand template, invoke `open_daily_note` IPC, open result path.
- [ ] Commands: `periodic:open-{weekly,monthly,quarterly,yearly}`, `periodic:next-note`, `periodic:prev-note` (detect active note's period from its filename format, step, skip-missing chronologically like upstream).
- [ ] `CalendarView.tsx`: week-number gutter column (`Wk` header + `W41` buttons) calling `openPeriodicNoteAt("weekly", weekStart)`; respect `calendarWeekStart` setting.
- [ ] Settings UI rows for the 4 new periods (folder/format/template each) in `periodicNotes.ts` spec.

## References (primary sources — read before coding)

- Plugin repo: https://github.com/liamcain/obsidian-periodic-notes
- README (weekly/monthly settings, template tags, commands): https://raw.githubusercontent.com/liamcain/obsidian-periodic-notes/main/README.md
- Calendar plugin README (week numbers, dots, weekly-note home): https://raw.githubusercontent.com/liamcain/obsidian-calendar-plugin/master/README.md
- Calendar wiki (tips, usage): https://github.com/liamcain/obsidian-calendar-plugin/wiki
- Daily-notes interface pkg (how dates/folders resolve): https://github.com/liamcain/obsidian-daily-notes-interface
- Basalt seams: `apps/desktop/src/renderer/shared/useCalendar.ts`, `crates/basalt-napi/src/commands/dailies/mod.rs`, `apps/desktop/src/renderer/features/templates/lib/expand-template.ts`, `features/templates/lib/date-format.ts`, `features/calendar/components/CalendarView.tsx`, `features/settings/lib/specs/dailies.ts`

## Search terms for the agent

- `liamcain obsidian-periodic-notes README weekly monthly settings`
- `obsidian-periodic-notes quarterly yearly notes release`
- `obsidian-periodic-notes next previous weekly note chronological`
- `liamcain obsidian-calendar-plugin week numbers weekly note`
- `obsidian periodic notes template tags sunday monday format`

## Acceptance

- Each period opens/creates with its own folder/format/template; `{{monday:YYYY-MM-DD}}` renders the correct date; next/prev jumps skip missing files; week gutter opens the weekly note; daily behavior byte-identical to before; full templates + calendar test modules green.

## Resolution

Resolved in `Basalt-wt4` (`feat/obsidian-parity-periodic`, commits `eee834ee`, `d5146954`, GitHub Issue #33 closed).
