---
title: "Execution & Performance"
description: "Basalt executes DQL in native Rust (crates/basalt-tables) against the vault's in-memory metadata, rather than interpreting queries in JavaScript on the UI thread."
section: guides
archetype: guide
order: 3
group: "Querying & Automation"
---
The Rust engine performs projection, source/predicate filtering, sorting, grouping, flattening, limiting and result shaping.

This page describes how a query actually executes and where performance work is targeted. Timings vary with hardware, vault contents, query shape and cache state; the numbers in the benchmark table are **targets**, not guarantees for arbitrary queries.

## Execution Pipeline

Every DQL block goes through these stages:

1. **Parse and plan** — the DQL text is parsed into a query plan (`TABLE`/`LIST`/`TASK`/`CALENDAR`, `FROM`, and an ordered list of data commands).
2. **Projection analysis and source filtering** — the engine scans the query's projections, `WHERE`, `SORT`, `GROUP BY` and `FLATTEN` expressions to decide which frontmatter keys, tags and links are needed. The `FROM` source is tested against indexed folder/tag/link data before a full `PageRow` is materialized.
3. **Row materialization and leading `WHERE` push-down** — for non-task queries, the leading contiguous `WHERE` commands are evaluated on lightweight candidate rows so non-matching notes are not fully materialized. `TASK` queries synthesize task rows and evaluate every `WHERE` in the main loop.
4. **Ordered command execution** — `WHERE`, `SORT`, `GROUP BY`, `FLATTEN`, and `LIMIT` execute in written order, each transforming the current working row set.
5. **Result shaping** — the final row set is projected into `QueryResult` columns and rows (`TABLE`, `LIST`, `TASK`, or `CALENDAR`), rendered by the editor block widget.

```
parse query → projection + FROM push-down → materialize rows
  → WHERE / SORT / GROUP BY / FLATTEN / LIMIT in written order → result
```

## Optimizations

### 1. Source Push-Down

The `FROM` clause is evaluated using vault indexes (tags, folders, link graph, and `outgoing()` resolution) before full rows are built. Notes outside the source never become candidate rows.

### 2. Projection Analysis

The engine collects referenced fields from every query clause so only needed frontmatter keys are decoded into page rows. Tag and link arrays are materialized only when a query references `file.tags`/`tags` or `file.outlinks`/links. This is also why some file stat and backlink fields are not available in the DQL fast path — see [DQL Overview](/docs/guides/dql/overview#available-fields).

### 3. Schwartzian Transform Sorting

For explicit `SORT` clauses, sort expressions are evaluated once per row into a compact key buffer, contiguous row indexes are sorted by those precomputed keys, and the rows are reordered once. Multi-key sorts are supported (`SORT a ASC, b DESC`).

If a query has **no** `SORT` command, the engine orders rows by path before command execution.

### 4. Top-K Selection

When a single-expression `SORT` is immediately followed by `LIMIT k`, the engine uses a bounded top-K heap instead of sorting the full candidate set:

```dql
TABLE file.name, rating
SORT rating DESC
LIMIT 10
```

Top-K applies only when all of these hold: exactly one sort field, `LIMIT k` directly follows `SORT` in the command list, and the sort is executed in order. Multi-field sorts fall back to the Schwartzian sort followed by truncation; `LIMIT` placed before `SORT` truncates first.

### 5. Value Ordering and Null Handling

Comparisons use the engine's canonical typed-value ordering rather than JavaScript coercion: `Null` compares lowest, same-type values compare normally, and cross-type comparisons follow the engine's deterministic type order. Unsupported arithmetic combinations and unknown function names evaluate to `Null` instead of aborting the query.

### 6. Expansion Limit

`FLATTEN` expansion and intermediate working sets are bounded by `MAX_EXPANDED_ROWS = 50,000`. Queries that exceed the limit fail with an evaluation-limit error instead of exhausting memory.

## Rendering Limits

- DQL blocks render the first **100 rows** in live preview, with **Show more** loading another 100 rows per click. Reading view and PDF/print render all rows returned by the engine.
- The block shows an inline error when parsing fails or the engine returns an error; a stale previous result stays visible while a refresh is in flight.
- `LIMIT` is applied by the engine before the widget's display window; a query without `LIMIT` may return many rows that the live block pages through 100 at a time.

## Benchmark Targets

The Rust engine has Criterion benchmarks at 25k-note vault scale (`crates/basalt-tables/benches/query_execution.rs`). These are performance **targets** used to guide optimization, not a claim that every query on every machine meets them:

| Benchmark | Query Scenario | 25k-Note Target |
| :--- | :--- | :--- |
| `dql_scan_and_filter` | `TABLE file.name, status WHERE status = "active"` | ≤ 5ms |
| `dql_sort_limit` | `SORT date DESC LIMIT 20` | ≤ 4ms |
| `dql_flatten_group` | Multi-level `FLATTEN tags` and `GROUP BY category` | ≤ 15ms |

Measure performance claims against a packaged 25k-note vault using the project benchmark tooling rather than extrapolating from small vaults.

