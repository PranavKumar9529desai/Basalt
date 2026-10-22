# basalt-task — Task Line Grammar

The task *grammar* layer (ADR-040, roadmap §3): checkbox-char ↔ status,
priority emoji ↔ level, the status cycle, signifier parsing, lossless line
serialization, and urgency scoring. Pure compute — depends only on
`basalt-types` and never touches the vault.

Query execution over vault metadata does **not** live here — it is in
`basalt-tables/src/task_query`, which depends on this crate for the grammar.
Dependency chain: `basalt-tables → basalt-task → basalt-types` (no cycles).

Dependencies: `basalt-types`, `chrono`, `serde`, `thiserror`.

## Modules

| Module       | Provides                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `line`       | `parse_task_line(line) -> Option<TaskLineRef>` — strict AST-free parse of one checkbox line: optional indent with `>` quote prefixes, then `- [` / `* [` / `N. [` marker, one status char, content. Inline `foo - [x] bar` is NOT a task; `[x]` without a marker is not. Mirrors `basalt-parser::task_scan::is_task_checkbox` |
| `serializer` | `build_task_line(&TaskLineParts) -> String` — canonical lossless writer; signifier order is the serializer's own and the parser is order-agnostic, so round-trips stay lossless |
| `signifiers` | Status/priority token vocabulary + cycles                                                                      |
| `urgency`    | `calculate_urgency` — composite score                                                                           |

## Public API

- `parse_task_line`, `TaskLineRef` — `indent` (whitespace + `>` quote
  prefixes), `status`, `description` (signifiers stripped,
  whitespace-collapsed), `signifiers`
- `build_task_line`, `TaskLineParts` — canonical layout
  `marker, description, priority, created, due, scheduled, start, done,
  cancelled, recurrence, tags` using the `➕📅⏳🛫✅❌` date emojis
- `Signifiers` (`parse_signifiers`, `is_signifier_token`, `OwnedSignifiers`) —
  first-wins parsing accepting both glued (`📅2024-01-07`) and separated
  (`📅 2024-01-07`) value forms; priority emojis `🔺⏫🔼🔽⏬`; tags stored
  without the leading `#` (scanner/query convention)
- `status_from_symbol` / `status_symbol` / `status_from_name` — checkbox char
  ↔ `TaskStatus`; unknown symbols map to `Todo`
- `next_in_cycle`, `DEFAULT_STATUS_CYCLE` — circular cycle `[Todo] ++ cycle`
  (default `[ ] → [/] → [x] → [ ]`)
- `priority_from_emoji` / `priority_emoji` / `priority_from_name` — emoji ↔
  `TaskPriority`; `None` for the default level
- `calculate_urgency(task: &TaskData, today: NaiveDate) -> i32` — priority
  (0–25) + due-date proximity (overdue 20–50, today 15, within 3d 10, within
  7d 5) + scheduled ≤ today (+5) + recurring (+2)

## Query execution

`collect_tasks`, `execute_task_query`, `TaskQuery` / `TaskFilter` / `TaskSort`
(and `TaskQueryError`) live in `crates/basalt-tables/src/task_query`
(ADR-037), with entry points re-exported from `basalt-tables`. Its benches
(`collect_all` / `status_filter` / `panel_query`) are in
`crates/basalt-tables/benches/task_query.rs` — there are no benches in this
crate.

## Documentation

- ADR-040: [Native Task Management System](../../docs/adr/native-features/040-native-task-management-system.md)
- ADR-034: [Markdown & Frontmatter Zero-AST Scanner + SIMD](../../docs/adr/editor/034-zero-ast-parser-simd-optimization.md)