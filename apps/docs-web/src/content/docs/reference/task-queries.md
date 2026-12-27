---
title: "Task Queries Reference"
description: "Reference for the line-based task query language used inside a fenced `tasks` block — filters, sorting, grouping, limits and layout."
section: reference
archetype: reference
order: 2
group: "Reference"
---
Reference for the line-based task query language used inside a fenced ` ```tasks ` block. The frontend parser (`packages/editor/src/block-widgets/task-query-parser/`) produces a typed `TaskQuery` plus display options; the Rust engine (`crates/basalt-tables/src/task_query/`) executes the filters, sorting, and top-K limit over indexed task rows.

---

## Block Structure

- The code fence language is `tasks`.
- Lines are trimmed; blank lines and lines beginning with `#` are skipped.
- Instructions are combined with **AND**. There is no boolean `OR` operator and no parenthesized expression syntax; each condition line is another required filter.
- Multiple instructions may share one line when the parser can split them (for example `not done limit 20`, `due this week sort by priority`). Value-consuming filters such as `tags include #work #urgent` keep the whole tag list as one instruction unless a trailing token starts a recognized instruction.
- Unrecognized instructions are collected in `unsupported` and shown in the widget's explain footer. They do not abort the rest of the query.
- A `limit` is passed to the Rust engine's top-K sort; the footer task count reflects the total before the limit.

---

## Status Filters

| Instruction | Engine behavior |
| :--- | :--- |
| `done` | Matches `done`, `cancelled`, and `non_task` (`is_done()` semantics) |
| `not done` | Matches `todo`, `in_progress`, `on_hold`; excludes `cancelled` (`is_todo()` semantics) |
| `status is <name>` | Equality against the status wire name |
| `status.type is <name>` | Same equality filter; the parser recognizes this spelling |

Status names accepted by the engine are the wire names `todo`, `in_progress`, `on_hold`, `done`, and `cancelled`. Spaces in `status is in progress` / `on hold` are normalized to underscores by the engine; names are matched case-insensitively.

---

## Priority Filters

Levels: `highest`, `high`, `medium`, `none`, `low`, `lowest` (ranks 0–5; higher priority is a smaller rank).

| Instruction | Behavior |
| :--- | :--- |
| `priority is <level>` | Exact level match |
| `priority above <level>` | Higher priority than the given level (`rank < target`) |
| `priority below <level>` | Lower priority than the given level (`rank > target`) |

`priority above` / `priority below` use the target's rank; an unknown level name falls back to rank 3 (`none`) for those comparisons. There is no `no priority` instruction and no `not` priority instruction in the parser.

---

## Date Filters

The parser recognizes the date fields `due`, `scheduled`, `start`, `created`, `happens`, `done`, and `cancelled`. The Rust `get_tasks` engine currently accepts only **`due`, `scheduled`, `start`, `created`, and `happens`**; a `done` or `cancelled` date filter is reported by the engine as an unsupported field error. `happens` resolves to `due`, else `scheduled`, else `start`.

Operators:

- `before <date>`, `on or before <date>`, `on <date>`, `after <date>`, `on or after <date>`
- A bare date/relative token is treated like `on` for a single day.
- `is empty` and `exists` test presence (also spelled `no <field> date` for emptiness).
- Available relative tokens: `today`, `tomorrow`, `yesterday`, `this week`, `next week`, `last week`. Weeks start on **Monday**.
- For a week range, `before` / `on or before` compare against the range start; `after` / `on or after` compare against the range end; a bare range emits an inclusive `on_or_after start` + `on_or_before end` pair.
- Date literals must be `YYYY-MM-DD`; relative dates are resolved against the current local date when the block is parsed.

There are no `this month` or `next month` tokens.

```text
not done
due before tomorrow
due on or before today
due this week
no scheduled date
scheduled exists
happens on 2026-10-15
```

---

## Text, Tag, and Path Filters

| Instruction | Behavior |
| :--- | :--- |
| `description includes <text>` | Case-insensitive substring on the task description; surrounding double quotes are stripped |
| `description equals <text>` | Case-insensitive full description equality |
| `tags include <tag> [...]` / `tags includes ...` | One filter per whitespace-separated tag; leading `#` is stripped; matches canonical hierarchical tag patterns |
| `path includes <text>` | Case-insensitive substring on the vault-relative path |
| `folder includes <text>` | Case-insensitive substring on the containing folder |
| `filename includes <text>` | Case-insensitive substring on the filename stem |

The parser does not emit `does not include` or `not equals` variants for these text filters.

---

## Recurrence & Dependency Filters

| Instruction | Behavior |
| :--- | :--- |
| `is recurring` | Recurrence text is present |
| `is not recurring` | Recurrence text is absent |
| `recurrence includes <text>` | Case-insensitive substring on the recurrence rule |
| `is blocked` | Emits `depends_on exists` |
| `is not blocked` | Emits `depends_on is_empty` |

**Limit:** the line language's `is blocked` / `is not blocked` currently check only the presence or absence of declared `⛔` dependencies. They do not inspect whether those dependency tasks are completed. The engine separately contains graph-aware `is_blocked` / `is_blocking` filters (using a task dependency index), but the query-block parser does not emit them.

---

## Sorting

Syntax: `sort by <field> [reverse]`

Parser-recognized fields and engine mapping:

| Parser field | Engine sort field |
| :--- | :--- |
| `due` | `due` |
| `priority` | `priority` |
| `urgency` | `urgency` |
| `status` | `status` |
| `status.type` | `status` |
| `description` | `description` |
| `path` | `path` |
| `filename` | `path` |
| `scheduled` | `scheduled` |
| `start` | `start` |
| `created` | `created` |
| `happens` | `happens` |
| `line` | `line` |

Semantics:

- With no `sort by` instructions, the default order is **urgency descending, due ascending, priority ascending, path ascending, line ascending**. Final tie-breaking is `(path, line)`.
- Default directions are ascending for fields except `urgency`; `reverse` reverses that field's comparison.
- **Undated tasks stay last in both directions** for date fields (`due`, `scheduled`, `start`, `created`, `happens`).
- Multiple `sort by` lines are accepted. The implementation compares the list in reverse, so the **last `sort by` line is the primary key** and earlier lines are secondary keys.
- When a `limit` is present, the engine may use a partial-selection top-K path; results must match full sort followed by truncation.

```text
sort by due
sort by priority
```

With these two lines, `priority` is the primary key and `due` breaks priority ties.

---

## Grouping

Syntax: `group by <field>`

Recognized parser fields: `status`, `status.name`, `status.type` (all map to `status`), `due`, `scheduled`, `start`, `created`, `priority`, `urgency`, `path`, `filename` (maps to `path`), and `recurrence`.

Rendering behavior:

- The frontend reads only `parsed.query.groups[0]`; additional group-by lines are not rendered as nested or multiple grouping levels.
- Group labels: status uses its wire name or `no status`; priority uses its level or `none`; date fields use `no due date`, `no scheduled date`, `no start date`, `no created date`; recurrence uses its rule text or `no recurrence`; path uses the path or `no path`.
- `group by urgency` is accepted by the parser, but the frontend's group-key switch does not have an urgency case; all rows land under one empty group label.
- Group headings are rendered in the order buckets are first encountered; rows inside a group keep engine result order.

There is no folder, tags, or filename grouping in the query-block language (use `path`; `filename` maps to the path field).

---

## Limit

`limit N` where `N` is an unsigned integer. The limit is applied by the Rust engine after filtering/sorting via its top-K path. There is no minimum-value validation beyond non-negative digits.

---

## Output & Display Instructions

Default display state: `view table`, every `hide*` flag `false`, `showUrgency` `false`.

| Instruction | Effect |
| :--- | :--- |
| `view table` | Table layout (Status, Task, Priority, Due, Tags, Source; secondary chips inside Task) |
| `view list` | Compact list rows |
| `short mode` | Sets short mode and hides priority, scheduled, recurrence, and tags |
| `full mode` | Restores the default display options (all hide flags off, table view) |
| `hide priority` | Suppress priority chip |
| `hide due date` | Suppress due date |
| `hide scheduled date` | Suppress scheduled date |
| `hide start date` | Suppress start date |
| `hide created date` | Suppress created date |
| `hide recurrence rule` | Suppress recurrence text |
| `hide tags` | Suppress tag chips |
| `hide task count` | Suppress footer count |
| `hide toolbar` | Suppress interactive toolbar in live preview |
| `show urgency` | Show the numeric urgency chip |

There is no `hide backlink` instruction.

Engine result columns are `File`, `Description`, `Status`, `Priority`, `Due`, `Scheduled`, `Tags`, `Urgency`, `Path`, `Line`, `Start`, `Created`, and `Recurrence`. In live preview, rows are interactive (checkbox toggles, row menu), and a "Show more" control appears if more than the default 100 rows are returned. Reading view, search preview, and PDF export render the same widget markup without interactive controls.

---

## Limits and Unimplemented Settings

- The parser is strictly AND-based; boolean `OR` / nested parentheses and `description does not include` are unsupported.
- The `tasksGlobalFilter` setting exists in the vault settings schema and Settings UI, but the current task indexing/query engine does not read or enforce it. Do not rely on it to filter query results.
- Groups render as flat sections, not collapsible accordions.
- `done` and `cancelled` date fields parse in the frontend but fail the engine's accepted-field validation, as noted above.

## Related Reference

- [Task Signifiers](/docs/reference/task-signifiers) — checkbox statuses, signifiers, urgency calculation.
- [Task Settings](/docs/guides/tasks/settings) — user-facing task settings guide.

