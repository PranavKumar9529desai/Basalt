---
sidebar_position: 1
---

# Task Format

Basalt tasks live directly inside your Markdown files as Markdown checklist items with optional inline signifiers. The Rust scanner extracts task lines during indexing while leaving the Markdown readable and editable as ordinary text.

## Basic Syntax

A task is a block-level list item whose marker is `-`, `*`, or an ordered marker like `1.`, followed by a checkbox token and content:

```markdown
- [ ] Write documentation
* [/] Review PR #42
1. [x] Ship the release
```

Indented tasks and tasks inside blockquotes are recognized:

```markdown
  - [ ] Nested task
> - [ ] Quoted task
```

The `+` list marker is not recognized as a task checkbox, and an inline `- [x]` in the middle of a sentence is not a task.

Adding signifiers keeps the line human-readable:

```markdown
- [ ] Ship v1.0 release 🔺 📅 2026-10-15 🛫 2026-10-01 🔁 every month ➕ 2026-09-01 #release
```

## Task Line Structure

A task line has:

1. Optional indentation or blockquote prefix.
2. List marker (`-`, `*`, or `N.`).
3. Checkbox bracket with one status character.
4. Description text.
5. Optional signifiers and `#tags`, in any order. Prose may appear before, between, or after signifiers.

Signifiers may be glued to their value or separated by a space. When the same signifier type appears more than once, the **first** occurrence wins and later duplicates are ignored for metadata while remaining in the line text. Reading a note never rewrites it; when Basalt edits a task line it serializes signifiers in the canonical order shown below.

## Checkbox Statuses

| Markdown | Status | Meaning |
| :--- | :--- | :--- |
| `- [ ]` | `todo` | Open task (default) |
| `- [/]` | `in_progress` | Active or underway |
| `- [?]` | `on_hold` | Paused / waiting |
| `- [x]` or `- [X]` | `done` | Completed |
| `- [-]` | `cancelled` | Dropped / obsolete |

Any other character inside the bracket is treated as `todo`. The status character is stored in the task's first bracket position.

:::note Date stamping
The parser recognizes `✅ YYYY-MM-DD` and `❌ YYYY-MM-DD` as done/cancelled date signifiers, but the auto-add date settings are currently declared in settings without runtime wiring — toggling or creating a task does not automatically stamp done, cancelled or created dates today. See [Task Settings](./settings.md).
:::

## Priorities

| Signifier | Priority | Urgency contribution |
| :--- | :--- | :--- |
| `🔺` | Highest | 25 |
| `⏫` | High | 20 |
| `🔼` | Medium | 15 |
| _(none)_ | None | 10 |
| `🔽` | Low | 5 |
| `⏬` | Lowest | 0 |

The urgency score used by task queries combines this priority contribution with due-date proximity, scheduled-date proximity and a small recurrence bonus. See [Querying Tasks](./querying.md#sorting-tasks).

```markdown
- [ ] Fix critical security bug 🔺
- [ ] Reorganize archive folder ⏬
```

## Dates

Dates use strict ISO 8601 format (`YYYY-MM-DD`) and must be valid calendar dates. Both `📅 2026-10-15` and glued forms such as `📅2026-10-15` are accepted.

| Signifier | Field | Meaning |
| :--- | :--- | :--- |
| `📅 YYYY-MM-DD` | `due` | Deadline |
| `🛫 YYYY-MM-DD` | `start` | Earliest date work should begin |
| `⏳ YYYY-MM-DD` | `scheduled` | Date allocated to work |
| `➕ YYYY-MM-DD` | `created` | When the task was created |
| `✅ YYYY-MM-DD` | done date | When the task was completed |
| `❌ YYYY-MM-DD` | cancelled date | When the task was cancelled |

```markdown
- [ ] Prepare quarterly budget 📅 2026-11-01 🛫 2026-10-20 ⏳ 2026-10-25
```

## Recurrence Rules

Recurrence uses `🔁` followed by an English rule beginning with `every`. Supported rules are:

- `every day`, `every week`, `every month`, `every year`
- `every N days`, `every N weeks`, `every N months`, `every N years` (for example `every 2 weeks`, `every 3 months`)
- `every <weekday>` (for example `every Tuesday`) — accepted as a weekly rule; the engine advances by 7 days from the anchor rather than snapping to the named weekday

The optional `when done` suffix is recognized at the end of the rule:

```markdown
- [ ] Weekly review 🔁 every week 📅 2026-10-05
- [ ] Deep clean coffee machine 🔁 every 3 weeks when done 📅 2026-10-01
```

:::note Recurrence limits
More elaborate Obsidian Tasks rules (such as `every weekday`, `every week on Monday`, or `every month on the 1st`) are retained as rule text on the line and displayed, but the recurrence calculator does not parse them and will not advance or spawn the next occurrence. Advancing happens when a recurring task is completed through the task-query toggle path (`toggle_task`), which inserts the next `todo` occurrence directly below with updated due date and cleared done/cancelled dates. The editor's checkbox/toggle commands rewrite the current line in place and do not spawn a new line. The scheduled date is currently preserved on the spawned occurrence regardless of the remove-scheduled setting.
:::

## Task IDs, Dependencies & On-Completion

- `🆔 <id>` assigns an identifier to a task (single value; first wins).
- `⛔ <id>` declares a dependency; the signifier is repeatable, so a task can list multiple dependencies.
- `🏁 <value>` records an on-completion marker (for example `🏁 keep` or `🏁 delete`).

```markdown
- [ ] Order motherboard 🆔 mb-101
- [ ] Assemble workstation ⛔ mb-101 📅 2026-10-12
```

`🆔`, `⛔` and `🏁` are parsed, preserved on edits and queryable (presence checks and dependency/blocked filters); Basalt does not currently execute an automatic action from `🏁` when a task is completed.

## Canonical Serialization

When Basalt writes a task line (task modal, command edits, Bases cell edits or `toggle_task`), signifiers are emitted in a stable order:

`description`, `priority`, `created`, `due`, `scheduled`, `start`, `done`, `cancelled`, `recurrence`, `id`, `depends_on`, `on_completion`, `tags`

Indentation and blockquote prefixes are preserved when editing a line in place.

## Next Steps

- Learn how to query and surface tasks with [Querying Tasks](./querying.md)
- Edit tasks without remembering emoji syntax with the [Task Modal](./modal.md)
- Configure task behavior in [Task Settings](./settings.md)
- Complete emoji syntax in the [Task Signifiers Reference](../../reference/task-signifiers.md)
