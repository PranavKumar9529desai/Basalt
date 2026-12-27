---
sidebar_position: 1
---

# DQL Overview

Basalt includes a native query engine for **DQL** (Dataview Query Language). Queries are parsed and executed in compiled Rust (`crates/basalt-tables`) against the vault's indexed metadata rather than by a JavaScript plugin on the UI thread. The engine is designed for large vaults, including 25,000+ note vaults, without blocking typing in the editor.

## Basic Usage

Embed a query in any Markdown note with a fenced code block tagged `dql` or `dataview`:

````markdown
```dql
TABLE status, rating, due AS "Due"
FROM #books AND "Reading"
WHERE rating >= 4
SORT rating DESC
LIMIT 10
```
````

The block renders the query result inline in the editor and reading view. In live preview the first 100 rows are shown with a **Show more** control (in 100-row increments); reading view and print/PDF render the full result.

## Query Types

| Form | Output |
| :--- | :--- |
| `TABLE [WITHOUT ID] expr [AS alias], ...` | Structured table. With no field list, emits one `File` column unless `WITHOUT ID` is given; explicit fields emit only those fields, in order. |
| `LIST [WITHOUT ID] [expr]` | Bullet list of notes, optionally with an evaluated expression per item. |
| `TASK` | Checklist task rows. Use the [tasks query block](../tasks/querying.md) for the richer task query language. |
| `CALENDAR [expr]` | Counts matching notes by date expression (default `file.day`) into `day` and `count` rows. |

## Anatomy of a Query

`FROM` selects the initial note universe, and the remaining data commands execute in **written order** (Dataview pipeline semantics), each transforming the current row set:

```dql
TABLE file.name, due, priority      -- projection
FROM #projects                      -- source universe
WHERE priority = "high"             -- filter
FLATTEN tags AS tag                 -- expand an array (optional)
GROUP BY tag                        -- group rows (optional)
SORT due ASC                        -- ordering
LIMIT 20                            -- truncation
```

Because commands are applied in order, `LIMIT 5 SORT ...` truncates before sorting, while `SORT ... LIMIT 5` sorts first. `WHERE` is applied to the source rows in both cases.

### `FROM` Sources

| Source | Meaning |
| :--- | :--- |
| `""` | All notes in the vault |
| `#tag` | Notes with the tag (tag matching follows the vault's tag identity rules) |
| `"Folder"` | Notes in `Folder` and its subfolders |
| `[[Note]]` | Notes that link to `Note` |
| `outgoing([[Note]])` | Notes linked from `Note` |
| `AND`, `OR`, `NOT`, `!`, parentheses | Boolean combinations of sources |

`FROM [[]]` (an empty link target that would mean "this note") is rejected with an error rather than widening silently. Pass an explicit link target instead.

## Available Fields

### Frontmatter and Inline Fields

Any key in a note's YAML frontmatter is accessible directly by name:

```dql
TABLE author, rating, category, summary
```

Inline `key:: value` fields (including `[key:: value]` and wrapped forms) are projected into the same row namespace. Frontmatter wins on an exact key collision; repeated inline keys collapse into a list.

### Note Metadata (`file.*`)

These fields are populated in the DQL fast path:

| Field | Type | Description |
| :--- | :--- | :--- |
| `file.name` | `string` | Basename without the final extension |
| `file.path` | `string` | Vault-relative path |
| `file.folder` | `string` | Parent directory |
| `file.ext` | `string` | Extension without the dot |
| `file.tags` | `array` | Frontmatter and inline tags |
| `file.outlinks` | `array` | Links originating from this note (alias `file.links`) |
| `file.day` | `date` | ISO date in the filename, or a `date`/`day` frontmatter value |

:::note Current DQL limits
The DQL fast path intentionally projects only what a query references. File stat fields (`file.size`, `file.ctime`, `file.mtime`, `file.cday`, `file.mday`) and `file.inlinks`, `file.backlinks`, `file.embeds`, `file.tasks`, `file.lists` and `file.aliases` are **not populated** in DQL today — they evaluate to `Null` or an empty list. Use a [Base](../bases.md) when you need file sizes/timestamps, backlinks, embeds, or derived task counts.
:::

## Expressions and Operators

### Comparison and Logic

- Comparisons: `=`, `==`, `!=`, `<`, `<=`, `>`, `>=`, and `in` (for example `status in ["todo", "in_progress"]`)
- Logic: `AND`, `OR`, `&`, `|`, `NOT`, `!`, with parentheses
- Arithmetic: `+`, `-`, `*`, `/`, `%`

```dql
WHERE (rating >= 8 AND status != "abandoned") OR !reviewed
```

`+` concatenates strings and appends lists; `*` repeats strings for positive counts; unsupported combinations evaluate to `Null` rather than aborting the whole query.

### Functions

Functions are resolved by name against the shared expression registry. Common groups include:

- Strings and text: `contains`, `icontains`, `lower`, `upper`, `split`, `replace`, `startswith`, `endswith`, `regexmatch`, `regextest`, `substring`, `truncate`
- Lists: `length`, `count`, `join`, `sort`, `reverse`, `unique`, `flat`, `slice`, `filter`, `map`, `nonnull`, `firstvalue`
- Numbers: `round`, `floor`, `ceil`, `trunc`, `sum`, `min`, `max`, `product`, `average`/`avg`/`mean`, `median`, `stddev`
- Dates and constructors: `date`, `dur`, `dateformat`, `durationformat`, `number`, `string`, `link`, `typeof`, `default`, `choice`

```dql
WHERE contains(file.tags, "#urgent")
WHERE length(file.outlinks) > 5
WHERE lower(file.name) = "readme"
```

Unknown function names do not throw: they evaluate to `Null`, consistent with the engine's "one bad column never aborts the query" rule.

## Limits and Behavior

- The working set for `FLATTEN` expansion is capped at **50,000 rows**; exceeding the cap returns an evaluation-limit error.
- Malformed queries and evaluation-limit violations render as an inline query error in the block.
- `TABLE`/`LIST`/`TASK`/`CALENDAR` share the same expression engine; see [Aggregation](./aggregation.md) for `GROUP BY`, `FLATTEN` and `rows`, and [Execution & Performance](./execution.md) for the pipeline and benchmark targets.

## Next Steps

- Perform grouping and calculations with [Aggregation (GROUP BY & FLATTEN)](./aggregation.md)
- Understand the query pipeline in [Execution & Performance](./execution.md)
- Expression and clause reference: [DQL Syntax Reference](../../reference/dql-syntax.md)
