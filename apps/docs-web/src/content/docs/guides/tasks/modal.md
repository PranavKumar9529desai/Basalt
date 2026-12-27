---
title: "Task Modal"
description: "The Task Modal is a native dialog for creating a task or editing an existing task line with structured fields, so you do not need to type emoji signifiers by hand."
section: guides
archetype: guide
order: 5
group: "Querying & Automation"
---

## Commands

| Command | Behavior |
| :--- | :--- |
| `Tasks: Create task` (`tasks:create`) | Opens the **New Task** dialog; saving inserts a new task line into the active note at the cursor |
| `Tasks: Edit task` (`tasks:edit`) | Opens the **Edit Task** dialog for the task line at the editor cursor |
| `Tasks: Set priority` (`tasks:set-priority`) | Opens the Edit Task dialog for the task line at the cursor |
| `Tasks: Set due date` (`tasks:set-due-date`) | Opens the Edit Task dialog for the task line at the cursor |
| `Tasks: Set scheduled date` (`tasks:set-scheduled`) | Opens the Edit Task dialog for the task line at the cursor |
| `Tasks: Postpone to tomorrow` (`tasks:postpone`) | Inline edit: sets or replaces the cursor task's `📅` due date with tomorrow |

The three `set-*` commands currently route to the same Edit Task dialog rather than separate prompt controls. The `⋯` row menu in a live `tasks` query block also exposes **Edit…** to open the dialog for that row.

### Editor Toggles

- `Tasks: Toggle done` (`tasks:toggle`, `Ctrl/Cmd+Enter`) and `Toggle task status` (`editor:toggle-task`) fast-toggle every task line touched by the cursor/selection: `done`/`cancelled` become `todo`; any other status becomes `done`. They work in place in the editor document.
- `Tasks: Cycle task status` (`tasks:cycle-status`) cycles the marker at the cursor through `todo` → `in_progress` → `done` → `todo` (the built-in editor cycle; `on_hold` and `cancelled` are outside it and cycle to `todo`).
- Clicking a task checkbox in the editor cycles through the built-in status cycle; `Ctrl/Cmd+click` performs the fast done/todo toggle.
- The configured `tasksStatusSequence` applies to task-query row toggles, not these editor shortcuts. See [Task Settings](/docs/guides/tasks/settings).

## Available Fields

The dialog is composed of native fields and uses the values you save to rebuild the task line through the canonical serializer.

### Description and Status

- **Description** — required plain-text input for the task title. It is the only required field.
- **Status** — shown only in Edit mode. Options: `Todo`, `In Progress`, `On Hold`, `Done`, `Cancelled`. A newly created task always starts as `todo`.

### Priority

Priority dropdown: `None`, `Highest`, `High`, `Medium`, `Low`, `Lowest`. Choosing `None` omits the priority emoji. Creation starts at `None`; the `tasksDefaultPriority` setting is not applied yet.

### Dates

- **Due**, **Scheduled**, **Start** — native date inputs (`YYYY-MM-DD`). Clearing an input removes that signifier.
- There are no Today/Tomorrow/Next-week shortcut buttons or full calendar pickers in the modal; these are plain date fields.
- If a recurrence is set, at least one of Due, Scheduled or Start must be present (validation error otherwise).

### Recurrence

A preset dropdown (`No recurrence`, `Every day`, `Every week`, `Every 2 weeks`, `Every month`, `Every year`) plus a **custom rule** text input. The saved rule is written after `🔁`; see [Task Format](/docs/guides/tasks/format#recurrence-rules) for the rules the engine can actually advance.

### Tags

A tag chip field: type a tag and press Enter (a leading `#` is stripped), remove chips with the × control, or press Backspace in the empty input to remove the last tag.

## Fields Not Exposed in the Modal

The modal intentionally does not expose controls for every signifier:

- No fields for **Created**, **Done** or **Cancelled** dates.
- No **Task ID** (`🆔`), **Depends On** (`⛔`) or **On-Completion** (`🏁`) fields.

When editing an existing task, the modal hydrates the editable fields and **preserves** the existing `created`, `done`, `cancelled`, `id`, `dependsOn` and `onCompletion` signifiers (as well as the line's indentation) when it rewrites the line. In Create mode those values start empty.

## Saving Behavior

- **Create** composes `- [ ] <description>` plus any selected signifiers/tags and inserts it at the active editor cursor, prefixed with a newline if needed. The `tasksNewTaskPosition` setting is not applied to this insertion today.
- **Save** (Edit mode) rebuilds the task line in canonical signifier order and replaces the original line in the active editor document. The editor document remains the single writer, so normal autosave and undo apply.
- **Cancel** or the close button dismisses the dialog without changing the note.
- Required-field and recurrence-date validation errors are shown inline; Save/Create is disabled while a save is in progress.
- Automatic done/cancelled/created date stamping is not wired in the current task runtime, so completing or creating a task will not append dates on its own.

Example result of saving a task with priority, due, scheduled and recurrence:

```markdown
- [ ] Prepare client demo ⏫ 📅 2026-10-20 ⏳ 2026-10-18 🔁 every 2 weeks #demo
```

