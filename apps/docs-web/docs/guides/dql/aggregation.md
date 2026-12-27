---
sidebar_position: 2
---

# Aggregation: GROUP BY & FLATTEN

Basalt's DQL engine supports group-by transformations, aggregate functions over groups, and array expansion with `FLATTEN`. Commands execute in written order, so command placement matters.

## `GROUP BY`

`GROUP BY <expr> [AS <alias>]` collapses rows into one row per distinct evaluated key:

```dql
TABLE status, count(rows) AS "Total Notes"
FROM #project
GROUP BY status
```

Grouping behavior:

- Groups are ordered by **first-seen key order** in the input row stream.
- Keys are compared by **typed value equality** — `Number(3)` and `Text("3")` are different groups; `null` is its own group.
- The grouping expression can be a field (`GROUP BY status`) or a computed expression (`GROUP BY length(tags)`). A computed group exposes the key as `key`; a simple field group can also be referenced by its field name in the output.
- Grouping is single-level: a second `GROUP BY` over already-grouped rows passes those groups through unchanged. Nested grouping is not implemented yet.
- Because commands run in written order, `LIMIT` before `GROUP BY` limits input rows before they are grouped.

### The `rows` Variable

Inside a grouped query, each group carries its member pages under `rows` (a list of page objects):

- `rows` itself is the list of member pages; `count(rows)` counts them and `length(rows)` returns the list size.
- `rows.<field>` collects that field across every member of the group, for example `rows.rating` or `rows.file.name`.
- `rows.file.name` renders as an array of links for the group.
- Bare fields inside a grouped projection are also collected across members — `count(priority)` is equivalent to `count(rows.priority)` in a group.

```dql
TABLE category, rows.file.name AS "Notes", avg(rows.rating) AS "Average Rating"
FROM #books
GROUP BY category
```

Outside a grouped query `rows` is not defined, so `count(rows)` evaluates to `0` rather than counting the whole vault. Group first when you need an aggregate.

## Aggregate Functions

Aggregate behavior comes from the ordinary list/value functions below. They are not restricted to `GROUP BY`; in a grouped query they are simply applied to the collected `rows` values.

| Function | Signature | Behavior |
| :--- | :--- | :--- |
| `count` | `count(rows)` / `count(rows.<field>)` | Counts non-`null` items (group size for `rows`; number of members that have the field for `rows.<field>`) |
| `length` | `length(rows)` / `length(rows.<field>)` | List/object/string length. Includes `null` entries, so it can exceed `count` on sparse fields |
| `sum` | `sum(rows.<field>)` | Folds addition over values. Propagates `null` if any collected value is `null`; empty input returns `null` |
| `avg` / `average` / `mean` | `avg(rows.<field>)` | Arithmetic mean; returns `null` if the sum is `null` or there are no values |
| `min` / `max` | `min(rows.<field>)` / `max(rows.<field>)` | Smallest/largest non-`null` value under DQL's value ordering |
| `median`, `stddev` | `median(rows.<field>)` | Numeric statistics over numeric values |
| `product` | `product(rows.<field>)` | Product of values |

:::note Null values in groups
`sum` and `avg`/`average` propagate `null` when a group contains a missing value (`rows.<field>` includes `null` for members without the field). Add `WHERE <field> != null` before `GROUP BY`, or wrap the list with `nonnull(rows.<field>)`, when a field is sparse. Date aggregation via `min(rows.due)` is also not reliable yet; prefer numeric fields for grouped min/max.
:::

### Example: Project Budget Summary

```dql
TABLE department,
      count(rows) AS "Projects",
      sum(rows.budget) AS "Total Allocated",
      avg(rows.budget) AS "Avg Budget"
FROM "Projects"
WHERE budget != null
GROUP BY department
SORT sum(rows.budget) DESC
```

---

## `FLATTEN`

`FLATTEN <expr> [AS <alias>]` expands an array or list so each item becomes its own row:

```dql
TABLE file.name, tag
FROM "Notes"
FLATTEN file.tags AS tag
```

Behavior and limits:

- A non-empty list emits one cloned row per item, with the item bound to the alias (or the expression text when no alias is given).
- An **empty list drops the source row** (it contributes zero rows).
- A scalar result is bound under the alias on a single row; it does not multiply rows.
- `FLATTEN` does nothing to rows that are already groups (`GROUP BY` before `FLATTEN` passes grouped rows through unchanged).
- Expansion is capped at **50,000** working rows; exceeding the cap returns an evaluation-limit error.

### Using FLATTEN for Calculated Columns

`FLATTEN` can also bind a computed value to a readable alias for later `WHERE` and `SORT` commands:

```dql
TABLE file.name, name_len
FROM "Essays"
FLATTEN length(file.name) AS name_len
WHERE name_len > 15
```

---

## Combining `FLATTEN` and `GROUP BY`

A common use is exploding tags and then counting tag frequency:

```dql
TABLE tag, count(rows) AS "Usage Count"
FROM ""
FLATTEN file.tags AS tag
WHERE tag != null
GROUP BY tag
SORT count(rows) DESC
LIMIT 20
```

1. `FROM ""` matches all notes in the vault.
2. `FLATTEN file.tags AS tag` emits one row per tag occurrence (notes with no tags emit zero rows).
3. `WHERE tag != null` discards untagged rows.
4. `GROUP BY tag` gathers rows sharing the same tag.
5. `count(rows)` counts occurrences per tag.
6. `SORT count(rows) DESC` orders from most used to least used, and `LIMIT 20` truncates the final rows.
