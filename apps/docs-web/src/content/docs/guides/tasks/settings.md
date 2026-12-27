---
title: "Task Settings"
description: "Task settings declared as flat vault-scoped keys — which options are wired in the current runtime and which are declared only."
section: guides
archetype: guide
order: 8
group: "Querying & Automation"
---
Task settings are declared as **flat, vault-scoped keys** in Basalt's settings schema (for example `tasksGlobalFilter`, not `tasks.globalFilter`) and appear under **Settings → Tasks**. They are stored in vault settings and read live.

Some task settings are fully wired in the current runtime, while others are declared in the schema/UI but not yet consumed by the task runtime. The table below reflects current code behavior.

## Configuration Options

| UI name | Setting key | Default | Current behavior |
| :--- | :--- | :--- | :--- |
| Global filter | `tasksGlobalFilter` | `""` | **Declared, not enforced.** Task indexing, `tasks` blocks and `TASK` queries do not currently apply this filter. Use query filters in `tasks`/DQL blocks instead. |
| Default priority | `tasksDefaultPriority` | `"none"` | **Declared, not applied.** The task modal starts new tasks at `None` and does not read this setting. |
| Auto-add done date | `tasksDoneDateAutoAdd` | `true` | **Declared, not wired.** Marking a task done does not automatically append `✅ YYYY-MM-DD`. |
| Auto-add cancelled date | `tasksCancelledDateAutoAdd` | `true` | **Declared, not wired.** Marking a task cancelled does not automatically append `❌ YYYY-MM-DD`. |
| Auto-add created date | `tasksCreatedDateAutoAdd` | `false` | **Declared, not wired.** Creating a task does not automatically append `➕ YYYY-MM-DD`. |
| Status cycle sequence | `tasksStatusSequence` | `"in_progress,done"` | **Wired for task-query row toggles.** Options: `"in_progress,done"` (`[ ] → [/] → [x] → [ ]`) or `"done"` (`[ ] → [x] → [ ]`). |
| New task position | `tasksNewTaskPosition` | `"above"` | **Declared, not applied.** The create modal inserts at the cursor today. |
| Remove scheduled date on recurrence | `tasksRemoveScheduledOnRecurrence` | `false` | **Declared, not wired.** Spawned recurring tasks currently keep their `⏳` scheduled date. |

## Status Cycle Behavior

- The **cycle** is `[todo, ...configured sequence]`. With the default `"in_progress,done"`: `todo → in_progress → done → todo`. With `"done"`: `todo → done → todo`. Statuses outside the configured cycle (such as `on_hold` or `cancelled`) move into the first entry of the cycle on the next toggle.
- `tasksStatusSequence` is passed by the app shell to `toggle_task` when toggling from a live `tasks` query block (row checkbox or row menu **Toggle task**). The backend also accepts a `status_sequence` argument for other callers.
- **Editor-side** interactions are separate and do not consult this setting:
  - clicking a task checkbox in the editor cycles `todo → in_progress → done → todo` (the built-in editor cycle); `Ctrl/Cmd+click` fast-toggles done/todo;
  - `Ctrl/Cmd+Enter` and `Tasks: Toggle done` fast-toggle touched lines between done and todo;
  - `Tasks: Cycle task status` uses the built-in editor cycle.

## Settings That Do Not Exist

There is **no** `tasksBoardColumns` setting (or board column order setting) in the settings schema, and no Task Board view is shipped in this build. See [Task Board](/docs/guides/tasks/board) for the current alternatives.

## Related

- [Task Format](/docs/guides/tasks/format) — signifiers and recurrence grammar
- [Task Modal](/docs/guides/tasks/modal) — what the create/edit dialog changes
- [Task Board](/docs/guides/tasks/board) — current status and alternatives
- [Settings Reference](/docs/reference/settings) — broader settings catalog

