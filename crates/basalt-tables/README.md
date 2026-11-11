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
  - `TaskQueryError` (thiserror, `Unsupported(String)`)
  - Entry points: `execute_task_query(vault, Option<&TaskQuery>)`,
    `TaskPlan::from_query`/`from_dql`, `collect_matching_tasks(vault, &TaskPlan)`,
    `execute_collected_tasks(...)` and `execute_dql_task_query(...)`

## Modules

| Module      | Provides                                                                 |
| ----------- | ------------------------------------------------------------------------ |
| `engine`    | `execute_query`, `DqlError` — pipeline + TABLE/LIST/TASK dispatch         |
| `query`     | `QueryColumn`, `QueryColumnType`, `QueryResult` — wire-result types for the frontend |
| `expr`      | internal — `eval_expr`, `eval_to_typed`, `field_value`, `collect_expr_fields`, `collect_query_projection`, `EvalCtx` |
| `page_row`  | internal — `PageRow` (path/tags/links/frontmatter), `build_page_rows_projected`, `matches_source_raw` |
| `task_query`| Task query execution — `TaskPlan`, `execute_task_query`, `execute_dql_task_query`, `collect_matching_tasks`, `execute_collected_tasks`, wire types |
| `output`    | `execute_table_query`, `execute_list_query` — internal TABLE/LIST rendering |
| `grouping`  | `group_rows` — internal GROUP BY bucketing                        |

## Task Queries

The `task_query` module (src/task_query/) is the only crate in the workspace
that reads the vault for task data (ADR-040 §4). Key behaviors:

- **Vault lock is scoped to collection only** — `collect_matching_tasks` reads
  vault metadata; the IPC layer drops the lock before running
  `execute_collected_tasks` off-thread (ADR-038).
- **One typed predicate plan** serves both the wire `TaskQuery` path and DQL.
  Unsupported fields/operators and unrepresentable DQL commands return errors
  instead of silently widening or emptying results.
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

| Area | Support |
|---|---|
| Query types | `TABLE`, `LIST` (with format), `TASK`, `CALENDAR`; `WITHOUT ID` for TABLE/LIST |
| Sources | `#tag`, `"folder"`, `[[incoming]]`, `and`/`or`/`&`/`|`/`NOT`, `-` negation, parentheses |
| Expressions | arithmetic (`+ - * / %`), comparisons, `and`/`or`/`&`/`|`, `!`/`NOT`, list/object literals, date and duration literals, wikilinks, tags |
| Postfix | `.field`, `[index]`, `(args)`; dotted-path swizzling (`rows.file.link`) |
| Lambdas | `(a, b) => expr` with lexical capture |
| Functions | the DataView registry: `date`, `dur`, `typeof`, `default`, `choice`, `contains`/`icontains`/`econtains`/`containsword`, `sort`, `reverse`, `filter`, `map`, `flat`, `slice`, `unique`, `reduce`, `join`, `split`, `regexmatch`/`regextest`/`regexreplace`, `replace`, `lower`/`upper`, `padleft`/`padright`, `substring`, `truncate`, `min`/`max`/`sum`/`product`/`average`/`minby`/`maxby`, `number`, `string`, `list`, `object`, `link`, `embed`, `elink`, `display`, `hash`, `meta`, `striptime`, `dateformat`, `durationformat`, `currencyformat`, `localtime` |
| Data commands | `FROM`, `WHERE`, `SORT` (`ASC`/`ASCENDING`/`DESC`/`DESCENDING`), `GROUP BY`, `FLATTEN`, `LIMIT`, `//` comments; commands execute in written order |
| Aggregation | `count`/`length`, `sum`, `avg`/`average`, `min`, `max` over `rows`/`rows.field` or a bare grouped field |

DQL `TASK` goes through this same pipeline: tasks are materialized as rows
with task fields merged over page fields, so WHERE/SORT/GROUP BY/FLATTEN and
the full function library apply. The typed `get_tasks` API still serves task
panels with its own 13-column wire contract.

Remaining gaps (tracked by the conformance matrix below): `FROM [[]]` (needs
the querying note's origin) and the unindexed `file.*` fields (`cday`, `ctime`,
`mtime`, `size`, `inlinks`, `lists`, `tasks`).

## DataView conformance suite

`tests/dataview_conformance.rs` measures Basalt's DQL against upstream
DataView's own test inputs. The corpus is harvested from a pinned
`blacksmithgu/obsidian-dataview` checkout (MIT) — see
[`tests/dataview/README.md`](tests/dataview/README.md).

```sh
cargo test -p basalt-tables --test dataview_conformance                         # ratchet check
cargo test -p basalt-tables --test dataview_conformance -- --nocapture          # gaps by feature area
BASALT_CONFORMANCE_BLESS=1 cargo test -p basalt-tables --test dataview_conformance  # update baseline
```

- 104 real DQL queries (upstream tests + docs + test-vault) — parse and execute.
- 148 evaluated expressions with DataView's computed value — compared as
  canonical JSON.
- `tests/dataview/baseline.json` is a ratchet: any status change, in either
  direction, fails the test until the baseline is re-blessed. That keeps the
  scoreboard honest instead of silently drifting.

Regenerate the corpus with `tools/dataview-conformance/generate.sh`.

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

- ADR-020: [DQL Query Engine — basalt-tables Crate](../../docs/adr/native-features/020-dql-query-engine.md)
- ADR-021: [DQL Aggregation — GROUP BY, FLATTEN, Aggregate Functions](../../docs/adr/native-features/021-dql-aggregation.md)
- ADR-037: [DQL Query Engine Execution & Optimization](../../docs/adr/native-features/037-dql-query-engine-execution-and-optimization.md)
- ADR-040: [Native Task Management System](../../docs/adr/native-features/040-native-task-management-system.md) — task query execution (§4)
- ADR-038: [Instant Two-Tier Boot & Decoupled Indexing Architecture](../../docs/adr/boot-vault/038-instant-two-tier-boot-and-decoupled-indexing.md) — no locks in queries
- ADR-023: [Rust Crates Quality Refactor](../../docs/adr/performance/023-rust-crates-quality-refactor.md)