---
title: "Querying Tasks"
description: "Native task queries over indexed task metadata: query filters, sorting, grouping, limits and interactive row actions."
section: guides
archetype: guide
order: 2
group: "Querying & Automation"
---
Basalt provides native task queries over the indexed task metadata. Use the dedicated `tasks` block for structured task lists, or the [DQL engine](/docs/guides/dql/overview) for full dataview-style queries.

## The `tasks` Code Block

Embed a dynamic task view in any note with a fenced code block tagged `tasks` (alias `task`):

````markdown
```tasks
not done
due before tomorrow
sort by urgency
```
````

Each instruction can be on its own line, and multiple instructions can share a line (`not done limit 20`). Lines starting with `#` are comments. Filter instructions are combined with logical **AND**; parenthesized or `OR` boolean expressions are not supported in `tasks` blocks (use DQL where needed). Unrecognized instructions are not fatal — they are listed in the block footer as unsupported.

## Filtering Tasks

### Status Filters

- `done` — completed tasks (`done` and `cancelled`)
- `not done` — open tasks (`todo`, `in_progress`, `on_hold`; excludes done/cancelled)
- `status is todo|in_progress|on_hold|done|cancelled` — exact status (`status.type is ...` is accepted as an alias; spaces like `in progress` and `on hold` are normalized)

### Priority Filters

- `priority is highest|high|medium|none|low|lowest`
- `priority above medium` — higher priorities than medium (Highest, High)
- `priority below high` — lower priorities than high (Medium, None, Low, Lowest)

`no priority` is not a filter instruction; use `priority is none`.

### Date Filters

Supported date fields: `due`, `scheduled`, `start`, `created`, and `happens` (the task's effective date across due/scheduled/start).

```tasks
due before tomorrow
due on 2026-10-15
due on or before today
due on or after 2026-11-01
scheduled today
happens before next week
no due date
due exists
scheduled is empty
```

- Operators: `before`, `on`, `on or before`, `on or after`, `after`, or a bare date/relative token (treated as `on`).
- Date targets: `YYYY-MM-DD`, `today`, `tomorrow`, `yesterday`, `this week`, `next week`, `last week`.
- Empty/existence checks: `no <field> date`, `<field> is empty`, `<field> exists`.
- `this month` / `next month` relative tokens are not recognized; `done`/`cancelled` date filters are also not supported in the task query engine yet.

### Text, Tags, Paths and Recurrence

- `description includes "client meeting"` / `description equals "..."` (double quotes are optional)
- `tags include #work` or `tags includes #work #urgent` (multiple tags on one line are ANDed)
- `path includes Projects/`, `folder includes "Daily"`, `filename includes "2026"` (text matching is case-insensitive)
- `recurrence includes week`
- `is recurring` / `is not recurring`

### Dependencies

- `is blocked` — the task has at least one `⛔` dependency signifier
- `is not blocked` — no dependency signifier

## Sorting Tasks

Syntax: `sort by <field> [reverse]`

Supported fields:

- `urgency`, `due`, `priority`, `status` (and `status.type`), `description`, `path` (alias `filename`), `scheduled`, `start`, `created`, `happens`, `line`

Multiple `sort by` lines combine into a multi-key sort; the **last `sort by` line is the primary key** (each preceding line breaks ties), and `reverse` on a field reverses that field's direction. Date fields keep undated tasks last in both directions.

If you omit sorting, the default order is:

1. `urgency` descending
2. `due` ascending
3. `priority` ascending
4. `path` ascending
5. `line` ascending

`urgency` is a computed score from priority, due-date proximity, scheduled date and a small recurrence bonus. Use `show urgency` to display it on rows.

## Grouping Tasks

`group by <field>` creates section headings with row counts in the rendered output. Only the **first** `group by` instruction is used for display; grouping is performed in the renderer after the query returns, not in Rust.

Supported grouping fields: `status`, `status.name`, `due`, `scheduled`, `start`, `created`, `priority`, `urgency`, `path`, `filename`, `recurrence`.

Group headings are rendered sections, not collapsible accordions, and unfilled date/status/recurrence fields use labels such as `no due date`, `no status` or `none`.

## Limit and Display Options

| Instruction | Effect |
| :--- | :--- |
| `limit <n>` | Restricts results to the first `n` tasks |
| `view table` / `view list` | Table (default) or compact bullet list rendering |
| `short mode` | Sets `hide priority`, `hide scheduled date`, `hide recurrence rule` and `hide tags` |
| `full mode` | Resets display options to the default (clears hide flags/short mode) |
| `hide priority` | Hides priority chips |
| `hide due date` | Hides due-date chips |
| `hide scheduled date` | Hides scheduled chips |
| `hide start date` | Hides start-date chips |
| `hide created date` | Hides created-date chips |
| `hide recurrence rule` | Hides recurrence chips |
| `hide tags` | Hides tag chips |
| `hide task count` | Hides the footer task count |
| `hide toolbar` | Hides the live-preview toolbar |
| `show urgency` | Shows the urgency score chip |

In live preview, the block renders the first **100 rows** with **Show more** (100 more per click). Reading view, search preview and PDF render static rows without toolbar or row menus and show the full result set.

## Interactive Capabilities

In live preview, `tasks` blocks are interactive:

- The toolbar rewrites the block's instructions (sort, group, display, limit) as an undoable document edit.
- Clicking a row checkbox calls `toggle_task` on the underlying note/line using the configured status cycle from [Task Settings](/docs/guides/tasks/settings). The checkbox updates in place after the write completes.
- Each row's `⋯` menu offers **Toggle task**, **Edit…** (opens the [Task Modal](/docs/guides/tasks/modal)) and **Open note**.
- Static surfaces (reading view, search preview, PDF) render non-interactive status indicators and no row menus or toolbar.

## Common Recipes

### Today's Focus

````markdown
```tasks
not done
happens on or before today
sort by urgency
```
````

### Overdue High-Priority Items

````markdown
```tasks
not done
due before today
priority above medium
sort by due
```
````

### Project Backlog

````markdown
```tasks
not done
path includes Projects/App
no due date
group by priority
sort by priority
```
````

## Next Steps

- [Task Format](/docs/guides/tasks/format) — signifiers and recurrence grammar
- [Task Modal](/docs/guides/tasks/modal) — create and edit tasks with structured fields
- [Task Settings](/docs/guides/tasks/settings) — which settings are wired today

