# basalt-tables — DQL Query Execution & Task Queries

Executes Dataview-style **DQL queries** against the vault's indexed metadata
(ADR-020, ADR-021, ADR-037): parses the query in `basalt-parser`, reads note
metadata from `basalt-vault`, and produces wire-result rows for the frontend.
This crate is also the **home of task query execution** — the engine moved
here from `basalt-task`, which keeps only the pure task *grammar*
(checkbox/status parsing, signifier serialization, urgency scoring) while
`basalt-tables` runs filters/sorts/limits against the vault and builds
`QueryResult` rows (ADR-040 §4).

Dependencies: `basalt-types`, `basalt-parser`, `basalt-vault`, `basalt-graph`,
`basalt-task`, `chrono`, `thiserror`, `serde`, `serde_yaml_ng`. Benchmarks use
`criterion` (dev).

## Query Pipeline

`execute_query` (src/engine.rs) runs a fixed pipeline:

1. **Parse** — `basalt_parser::parse_query(dql)` → `QueryPlan`.
2. **Projection analysis & predicate push-down** — `collect_query_projection`
   determines which frontmatter keys, tags, and links the query touches;
   `build_page_rows_projected` materializes `PageRow`s only for notes matching
   the `FROM` source, cloning frontmatter/tags/links only when requested
   (ADR-037 §1 (Predicate & Source Push-Down)).
3. **Data commands execute in written order** (Dataview semantics — `LIMIT 5
   SORT ...` limits before sorting, mid-chain `GROUP BY` is legal):
   - `WHERE expr` — retain rows where the expression is truthy
   - `SORT field [ASC|DESC]` — Schwartzian transform (sort key pre-evaluated
     once per row); when immediately followed by `LIMIT k`, a streaming
     Top-K heap selection runs instead (O(N log k))
   - `GROUP BY expr` — bucket rows into group rows (key + members)
   - `FLATTEN expr [AS name]` — evaluate per row; `List` results split the row
     into one row per element with the element injected under the alias
   - `LIMIT n` — truncate
   - Working rows are capped at 50,000; exceeding the ceiling of a FLATTEN
     expansion returns `DqlError::EvaluationLimitExceeded`
4. **Dispatch by query type** — `TABLE` → column rendering,
   `LIST` → single `File` link column, `TASK` → the task query pipeline
   ([below](#task-queries)).

## Public API

- `execute_query(vault: &Vault, dql: &str) -> Result<QueryResult, DqlError>` —
  parse + execute a DQL query. `DqlError` is a thiserror enum with
  `Parse` (from `basalt_parser::ParseError`), `EvaluationLimitExceeded`,
  `Runtime`, and `Task` (from `TaskQueryError`) variants (ADR-023).
- Wire-result types (`query` module, serde `snake_case`, ADR-023 §2.3):
  - `QueryResult { columns, rows, total }` — `total` is the pre-`LIMIT` row
    count; rows are `Vec<TypedValue>`
  - `QueryColumn { name, type_ }`, `QueryColumnType::{Text, Number, Date,
    Checkbox, Link, List}` with `from_typed` inference
- Task query surface (re-exported from `task_query`):
  - `TaskQuery { filters, sorts, groups, limit }` — `filters` AND-combined,
    `sorts` applied in order, `groups` produce section headings
  - `TaskFilter { field, op, value }` — fields: status, due, priority,
    description, tags, path, folder, filename, recurrence, depends_on,
    scheduled, start, created, happens; ops: equals, not_equals, above,
    below, before, after, on_or_before, on_or_after, includes, is_empty,
    exists, plus the status semantics `done`/`not_done`
  - `TaskSort { field, reverse }` — fields: due, priority, urgency, status,
    description, path, scheduled, start, happens, created, line
  - `TaskQueryError` (thiserror, `Runtime(String)`)
  - Entry points: `execute_task_query(vault, Option<&TaskQuery>)`,
    `collect_tasks(vault)`, `collect_matching_tasks(vault, &[TaskFilter])`
    (fused collect + filter push-down), `execute_collected_tasks(...)` and
    `execute_collected_tasks_filtered(...)` (run the filter → sort → limit →
    row pipeline over already-collected tasks without touching the vault)

## Modules

| Module      | Provides                                                                 |
| ----------- | ------------------------------------------------------------------------ |
| `engine`    | `execute_query`, `DqlError` — pipeline + TABLE/LIST/TASK dispatch         |
| `query`     | `QueryColumn`, `QueryColumnType`, `QueryResult` — wire-result types for the frontend |
| `expr`      | internal — `eval_expr`, `eval_to_typed`, `field_value`, `collect_expr_fields`, `collect_query_projection`, `EvalCtx` |
| `page_row`  | internal — `PageRow` (path/tags/links/frontmatter, `name()`/`folder()`), `build_page_rows_projected`, `matches_source_raw`, `extract_projected_frontmatter` |
| `task_query`| Task query execution — `execute_task_query`, `collect_tasks`, `collect_matching_tasks`, `execute_collected_tasks`, `execute_collected_tasks_filtered`, `TaskQuery`, `TaskFilter`, `TaskSort`, `TaskQueryError` |
| `output`    | `execute_table_query`, `execute_list_query` — internal TABLE/LIST rendering |
| `grouping`  | `group_rows` — internal GROUP BY bucketing                        |

## Task Queries

The `task_query` module (src/task_query/) is the only crate in the workspace
that reads the vault for task data (ADR-040 §4). Key behaviors:

- **Vault lock is scoped to collection only** — `collect_tasks` /
  `collect_matching_tasks` are the only vault-touching phases; the IPC layer
  drops the lock before running `execute_collected_tasks` off-thread
  (ADR-038).
- **Fused collect + filter** (`collect_matching_tasks`, ADR-037 §1 (Predicate & Source Push-Down)):
  filters evaluate against *borrowed* tasks during iteration; `TaskData`
  clones are created only for survivors. Degenerates to `collect_tasks` with
  no filters.
- **Status matching by enum name** — `TaskStatus::name()` yields the serde
  `snake_case` wire names (`in_progress`, `on_hold`, `non_task`); the parser
  emits dedicated `done`/`not_done` ops backed by `is_done()`/`is_todo()`, so
  `not done` excludes cancelled tasks.
- **`sort by happens` keeps undated tasks last** in both directions.
- **Urgency sorting** uses `basalt_task::calculate_urgency`; sort fields are
  precomputed once per task (Schwartzian transform, ADR-037 §2 (Schwartzian Transform & Top-K Heap)) and a
  `limit` of `k < n` applies top-K selection (`select_nth_unstable_by`,
  O(N + k log k)).
- **Column layout is a wire contract** — result columns append (never
  insert): the frontend addresses rows by stable positional indices, so new
  anchor columns (Start, Created, Recurrence) land after the originals.
  Absent values ship as `TypedValue::Null`.

## Supported Features

| Command / Feature | Description |
|---|---|
| `GROUP BY <field>` | Group rows by a field value; aggregate functions operate over the group's `rows` |
| `FLATTEN <expr> AS <name>` | Evaluate an expression per row, injecting the result as a synthetic field |
| `count(rows)` / `length(rows)` | Number of rows in the current group |
| `count(field)` / `length(field)` | Non-null count of a field across group members |
| `sum(rows.field)` | Sum of a numeric field across group members |
| `avg(rows.field)` / `average(rows.field)` | Arithmetic mean of a numeric field |
| `min(rows.field)` / `max(rows.field)` | Extremum of a numeric field |
| `WHERE bare_field` | Tests truthiness (Checkbox true, non-null) |
| Date detection | `YYYY-MM-DD` and `YYYY-MM-DDTHH:...` strings convert to `TypedValue::Date` |

## Benchmarks

```sh
cargo bench --bench query_execution -p basalt-tables   # DQL pipeline (1k/5k/25k vaults)
cargo bench --bench task_query -p basalt-tables        # task queries (ADR-040 gates)
```

- `benches/query_execution.rs` — `query_execution` group (`table_from_tag`,
  `list_sort_limit`, ADR-037 `scan_and_filter`, `sort_limit`) and
  `aggregation` group.
- `benches/task_query.rs` — `task_query` group (`collect_all`,
  `status_filter`, `panel_query`) and `urgency_sort_dump` group. Per
  ADR-040, at 25k-note vaults: full task query < 50 ms, urgency sort
  < 10 ms.

An interactive runner is available as `cargo run --example dql_runner -p
basalt-tables` (populates a demo vault, runs a set of DQL statements).

## Documentation

- ADR-020: [DQL Query Engine — basalt-tables Crate](../../docs/adr/020-dql-query-engine.md)
- ADR-021: [DQL Aggregation — GROUP BY, FLATTEN, Aggregate Functions](../../docs/adr/021-dql-aggregation.md)
- ADR-037: [DQL Query Engine Execution & Optimization](../../docs/adr/037-dql-query-engine-execution-and-optimization.md)
- ADR-040: [Native Task Management System](../../docs/adr/040-native-task-management-system.md) — task query execution (§4)
- ADR-038: [Instant Two-Tier Boot & Decoupled Indexing Architecture](../../docs/adr/038-instant-two-tier-boot-and-decoupled-indexing.md) — no locks in queries
- ADR-023: [Rust Crates Quality Refactor](../../docs/adr/023-rust-crates-quality-refactor.md)