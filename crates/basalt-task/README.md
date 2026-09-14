# basalt-task — Native Task Management & Query Engine

Scans `- [ ]` task lines inside notes and executes ` ```tasks ` block queries
against them (ADR-048). Parser lives in `basalt-parser`, note data lives in
`basalt-vault`.

Depends on `basalt-types`, `basalt-parser`, `basalt-vault`.

## Public API

- `collect_tasks(vault, …) -> TaskCollection` — scan all task lines with
  O(1) amortized line-number access
- `execute_task_query(vault, query) -> Result<QueryResult, TaskQueryError>` —
  full filter / sort / group / limit pipeline
- `execute_collected_tasks{,_filtered}(…)` — run a query against an already
  collected set (panel reuse)
- `collect_matching_tasks` — single-flight collector used by the task dock
- `parse_task_line`, `TaskLineRef`, `TaskFilter`, `TaskQuery`, `TaskSort`
- `Signifiers` (`is_signifier_token`, `next_in_cycle`, `parse_signifiers`,
  `priority_from_name`, `status_from_name`, …) — `- [ ]`/`- [x]`/`> [!todo]`
  signifier vocabulary
- `calculate_urgency` — due-date + priority urgency scoring
- `build_task_line`, `TaskLineParts` — serializer for editor edits

## Modules

| Module | Provides |
| ------ | -------- |
| `line` | `parse_task_line` — AST-free scan of a single task line |
| `query` | Query execution. Folder split by pipeline stage: `types` (`TaskQuery`/`TaskFilter`/`TaskSort`/`TaskQueryError`), `rows` (row projection), `filter` (prepared predicates + 3VL), `sort` (Schwartzian key build + permutation), `exec` (collect + top-K heap + fused push-down), `tests` |
| `serializer` | `build_task_line` — canonical task-line writer |
| `signifiers` | Status/priority token vocabulary + cycles |
| `urgency` | `calculate_urgency` — urgency scoring |

## Documentation
- ADR-048: [Native Task Management System](../../docs/adr/048-native-task-management-system.md)
- ADR-045: [DQL Query Engine Execution & Optimization](../../docs/adr/045-dql-query-engine-execution-and-optimization.md)
- ADR-041: [Markdown & Frontmatter Zero-AST Scanner + SIMD](../../docs/adr/041-zero-ast-parser-simd-optimization.md)

## Running Benchmarks

```sh
cargo bench -p basalt-task   # task_query: collect_all / status_filter / panel_query
```