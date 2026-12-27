---
title: "Task Signifiers Reference"
description: "Reference for the task-line grammar: checkboxes, statuses, dates, priorities, recurrence, IDs, dependencies and completion markers."
section: reference
archetype: reference
order: 7
group: "Reference"
---
Reference for the task-line grammar implemented by the canonical task scanner (`basalt-parser::task_scan`), the shared task types (`basalt-types`), and the line parser/serializer (`basalt-task`).

---

## Task Line Recognition

A line is a task only when it has a valid list marker followed by a checkbox at the start of the content:

- Marker: `-`, `*`, or a numbered marker `N.` (for example `1. `).
- Prefix before the marker may contain indentation and blockquote markers (`> `, `>> `).
- Exactly one space separates the list marker from `[`; `-  [ ]` and `1) [ ]` are not tasks.
- The checkbox is `[`, one status character, `]`. Unknown status characters map to `todo`.
- Inline checkbox text such as `foo - [ ] bar` or `[x] no marker` is not a task.

The scanner skips fenced code blocks and frontmatter. Tasks carry their 1-based line number and the nearest preceding ATX heading as their `section`. Nested-task completion is derived into `fully_completed` (`completed` plus every more-indented descendant complete).

---

## Checkbox Statuses

| Marker | Status | Wire name | Meaning |
| :--- | :--- | :--- | :--- |
| `- [ ]` | `Todo` | `todo` | Open task (default) |
| `- [/]` | `InProgress` | `in_progress` | Work in progress |
| `- [?]` | `OnHold` | `on_hold` | Paused / waiting |
| `- [x]` / `- [X]` | `Done` | `done` | Completed |
| `- [-]` | `Cancelled` | `cancelled` | Dropped / abandoned |

Any other status character is parsed as `todo`. `NonTask` exists in the query engine's status model but is not emitted by task scanning.

### Status cycling

The default cycle is **`[ ]` → `[/]` → `[x]` → `[ ]`** (the vault setting `tasksStatusSequence` defaults to the comma-separated string `"in_progress,done"`; `"done"` cycles `[ ]` ↔ `[x]`). A status outside the configured cycle starts at the cycle's first status when toggled.

---

## Priority Signifiers

Priority is first-wins on a task line: only the first priority emoji is used.

| Emoji | Level | Numeric rank | Urgency contribution |
| :--- | :--- | :---: | :---: |
| `🔺` | `highest` | 0 | +25 (`(5 - 0) * 5`) |
| `⏫` | `high` | 1 | +20 (`(5 - 1) * 5`) |
| `🔼` | `medium` | 2 | +15 (`(5 - 2) * 5`) |
| _(omitted)_ | `none` | 3 | +10 (`(5 - 3) * 5`) |
| `🔽` | `low` | 4 | +5 (`(5 - 4) * 5`) |
| `⏬` | `lowest` | 5 | 0 (`(5 - 5) * 5`) |

A glued suffix after a priority emoji (for example `🔺v2`) keeps the suffix as part of the description.

---

## Date Signifiers

Dates must be calendar-valid ISO `YYYY-MM-DD` (`chrono::NaiveDate`). Both glued (`📅2026-01-01`) and space-separated (`📅 2026-01-01`) values are accepted. Invalid or non-ISO values are not dates and remain in the description.

| Emoji | Field | Meaning |
| :--- | :--- | :--- |
| `📅` | `due` | Deadline |
| `🛫` | `start` | Earliest start |
| `⏳` | `scheduled` | Scheduled work day |
| `➕` | `created` | Creation date |
| `✅` | `done` | Completion date |
| `❌` | `cancelled` | Cancellation date |

Each date kind is first-wins: a second `📅` does not replace the first. Duplicate signifier values are consumed and dropped from the description.

---

## Recurrence

`🔁` starts the recurrence rule. The rule text runs until the next signifier token (or end of line) and is stored verbatim **minus** a trailing `when done` suffix, which is stored separately as `recurrence_when_done`.

Supported rule shapes accepted by the recurrence engine (`parse_recurrence_rule`):

| Rule | Meaning |
| :--- | :--- |
| `every day` / `every week` / `every month` / `every year` | Step 1 of that unit |
| `every N days` / `weeks` / `months` / `years` | Step `N` |
| `every <weekday>` | Weekly step 1 (`Monday` … `Sunday`, case-insensitive) |

Notes and limits:

- `when done` makes the next occurrence anchor to **today** rather than the task's due date (or today when the task has no due date).
- Without `when done`, the next occurrence is calculated from the due date; if there is no due date, today is used as the base.
- Month and year additions clamp to the target month's last day (Jan 31 + 1 month → Feb 28; Feb 29 + 1 year → Feb 28 non-leap).
- More elaborate prose such as `every weekday`, `every week on Monday`, or `every month on the 1st` is stored in the rule text but is **not** parsed by `parse_recurrence_rule`, so it yields no next occurrence.
- The signifier parser does not validate the rule text; recognition and next-date calculation happen in the recurrence engine.

---

## Relationship & Workflow Signifiers

| Emoji | Syntax | Field | Behavior |
| :--- | :--- | :--- | :--- |
| `🆔` | `🆔 <id>` | `id` | First-wins single token; value may be glued or separated |
| `⛔` | `⛔ <id>` | `depends_on` | Repeatable; each occurrence adds one dependency ID |
| `🏁` | `🏁 <value>` | `on_completion` | First-wins single token; stored verbatim |

`🏁` values are commonly `keep` or `delete`, but the parser does not validate the value — it stores whatever token follows the signifier. The same parser also carries tags (`#tag`) without the leading `#`; tag boundaries follow the shared vault tag rules, so punctuation after the tag name remains in the description.

---

## Urgency Scoring

Urgency is computed from the parsed task and the current local date (`calculate_urgency`):

| Component | Contribution |
| :--- | :--- |
| Priority | `(5 - rank) * 5` → 0–25 |
| Due date | Overdue: `20 + min(days_overdue, 30)` → 20–50; due today: +15; due in 1–3 days: +10; due in 4–7 days: +5; later/none: 0 |
| Scheduled date | +5 when `scheduled <= today` |
| Recurrence | +2 when a recurrence rule is present |

The priority contribution is positive for every level (including `none` at +10 and `low` at +5); there are no negative weights.

---

## Description & Canonical Serialization

The description contains every non-signifier word in source order, whitespace-collapsed to single spaces. Prose before **and after** signifiers is preserved (`Ship 🔺 v2 now` → description `Ship v2 now`). Signifier values are removed from the description; glued leftovers after a priority or tag boundary are kept.

The serializer writes a canonical layout:

`marker, description, priority, ➕ created, 📅 due, ⏳ scheduled, 🛫 start, ✅ done, ❌ cancelled, 🔁 recurrence, 🆔 id, ⛔ dependencies, 🏁 on-completion, #tags`

Indentation from the original line is preserved when re-serializing a parsed task.

---

## Related Reference

- [Task Queries](/docs/reference/task-queries) — ` ```tasks ` query blocks and their field/filter/sort grammar.
- [Settings Reference](/docs/reference/settings) — task-related vault settings and their defaults.

