# T3: Tasks — Recurrence Auto-Cloning on Completion & DAG Dependency Resolution

Part of #31

- **Type**: task
- **Status**: closed (completed in `Basalt-wt3` on `feat/obsidian-parity`, commit `b9ab8b37` — DO NOT TOUCH in `Basalt-wt4`)
- **Blocked by**: none

## Question

Bring Basalt's task engine to `obsidian-tasks-group/obsidian-tasks` parity (4.39M downloads) on the two missing runtime behaviors: (1) completing a recurring task auto-spawns the next occurrence; (2) `id` / `depends on` resolve into `is blocked` / `is blocking` query predicates.

## Context

**Upstream behavior.** Tasks supports emoji signifiers (`📅 due`, `⏳ scheduled`, `🛫 start`, `➕ created`, `✅ done`, `❌ cancelled`, `🔁 recurrence`, priority `🔺⏫🔼🔽⏬`), recurrence rules (`🔁 every day`, `🔁 every 2 weeks on Tuesday`, `🔁 when done`), and automatic next-occurrence generation on completion (due-date-anchored by default, today-anchored with `when done`). Query blocks (` ```tasks `) filter/sort/group on every field including `is recurring`, `is blocked`, `is blocking`, with boolean combinators.

**Basalt reality (verified 2026-10-12).** Grammar is strong, runtime is not:
- `crates/basalt-task/src/signifiers.rs` (lines ~219-241) parses recurrence text + `when done` suffix into `out.recurrence: Option<String>` + `out.recurrence_when_done: bool`. Dates/priorities are first-wins.
- `crates/basalt-task/src/urgency.rs` — composite urgency score (priority + due proximity + scheduled + recurring).
- `crates/basalt-tables/src/task_query/` (`types.rs`, `filter.rs`, `exec.rs`, `dql.rs`) — AND-combined `TaskFilter { field, op, value }`, sorts, groups, limit.
- `toggle_task_blocking` (`crates/basalt-napi/src/commands/tasks/mod.rs:139-182`) flips the checkbox char via `next_in_cycle` + `build_task_line` + `write_and_reindex` — and STOPS. No recurrence clone, no next-date math, no line insertion.
- `id` / `depends on` are stored signifiers but no query predicate resolves the DAG.

## Architecture — new files, not bloat

Do NOT inline date math into `toggle_task_blocking`. Isolate recurrence as a pure Rust module + one surgical call site:

```
crates/basalt-task/src/
  recurrence.rs   # NEW: parse_recurrence_rule() + calculate_next_occurrence()
crates/basalt-tables/src/task_query/
  deps.rs         # NEW: blocked_by / blocking resolution over collected tasks
```

`toggle_task_blocking` gains exactly one branch: if `next == Done && recurrence.is_some()`, compute next date, build the `Todo` clone, insert below current line, single `write_and_reindex`.

## What exactly needs to be done

- [ ] `parse_recurrence_rule(rule: &str) -> Option<RecurrenceRule { step, unit: Day|Week|Month|Year, when_done }>`: cover `every day|week|month|year`, `every N days|weeks|months|years`, `every <weekday>` variants, optional trailing `when done`.
- [ ] `calculate_next_occurrence(base_due, rule, today)`: anchor = `today` when `when_done` else `base_due`; month/year addition clamps to last-day-of-month; returns `NaiveDate`.
- [ ] `toggle_task_blocking`: on transition to `Done` with recurrence, insert the next-occurrence `Todo` line (same description/priority/tags/recurrence, new due, cleared done/cancelled) directly below; one atomic write; return new status as today.
- [ ] `deps.rs`: `is_blocked(task, all_tasks)` (any `depends on` id not done) + `is_blocking(task, all_tasks)` (any other task depends on this id and is not done); wire as `TaskFilter` fields `is_blocked` / `is_blocking`.
- [ ] Query coverage: `is recurring` / `is not recurring` + recurrence text match already partially exist — verify against `TaskFilter.field = "recurrence"`; add `filter by function`-equivalent only if cheap (else record as out-of-scope in Resolution).
- [ ] Characterization tests: `🔁 every day` from due-date anchor; `🔁 every 2 weeks … when done` from today anchor; month-end clamp (Jan 31 + 1mo = Feb 28/29); blocked/blocking DAG fixture.

## References (primary sources — read before coding)

- Plugin repo: https://github.com/obsidian-tasks-group/obsidian-tasks
- Quick Reference (filters/sorts/groups matrix): https://raw.githubusercontent.com/obsidian-tasks-group/obsidian-tasks/main/docs/Quick%20Reference.md
- Introduction: https://github.com/obsidian-tasks-group/obsidian-tasks/blob/main/docs/Introduction.md
- Recurring tasks guide: https://publish.obsidian.md/tasks/Getting+Started/Recurring+Tasks
- Grouping / Layout / Combining-filters guides: https://publish.obsidian.md/tasks/Queries/Grouping
- Basalt seams: `crates/basalt-task/src/signifiers.rs`, `crates/basalt-task/src/urgency.rs`, `crates/basalt-tables/src/task_query/types.rs`, `crates/basalt-napi/src/commands/tasks/mod.rs`, `apps/desktop/src/renderer/features/tasks/lib/rowActions.ts`, `apps/desktop/src/renderer/features/tasks/components/create-task-modal/`

## Search terms for the agent

- `obsidian-tasks-group obsidian-tasks recurrence when done next occurrence`
- `obsidian tasks recurrence rule every 2 weeks syntax`
- `obsidian-tasks is blocked is blocking depends on id`
- `obsidian tasks query block filters sorting grouping quick reference`
- `obsidian tasks on completion delete keep recurrence`

## Acceptance

- Toggling a `🔁 every day` task to done leaves the done line in place AND inserts a fresh `[ ]` line with due +1 period; `when done` anchors to today; non-recurring toggle path unchanged (zero extra allocation); blocked/blocking predicates correct on a 3-task DAG fixture; full `basalt-task` + `basalt-tables` task_query suites green.

## Resolution

Resolved in `Basalt-wt3` (`feat/obsidian-parity`, commit `b9ab8b37`, GitHub Issue #34 closed). Implemented in `crates/basalt-task/src/recurrence.rs` and `crates/basalt-tables/src/task_query/deps.rs`.
