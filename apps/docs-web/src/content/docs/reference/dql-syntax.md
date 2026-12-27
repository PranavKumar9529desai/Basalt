---
title: "DQL Syntax Reference"
description: "Reference for Basalt's Dataview Query Language parser (crates/basalt-parser/src/query/) and execution engine (crates/basalt-tables/)."
section: reference
archetype: reference
order: 5
group: "Reference"
---
DQL runs inside a fenced `dataview` or `dql` code block. Bases filters and formulas use the same expression grammar (see [Bases Syntax](/docs/reference/bases-syntax)).

---

## Query Structure

```text
<HEADER> [fields] 
[FROM <source>]
[WHERE <expr>]
[SORT <expr> [ASC|DESC], ...]
[GROUP BY <expr> [AS alias]]
[FLATTEN <expr> [AS alias]]
[LIMIT <unsigned int>]
```

- Comments begin with `//` and run to end of line; `//` inside a quoted string is not a comment.
- Clauses after `FROM` may be repeated and are executed **in written order**. `LIMIT` before `SORT` limits before sorting, and `FLATTEN` after `LIMIT` operates on the limited rows.
- `FROM` is optional; the default row set is the vault's notes.
- Parsing fails on syntax errors and any trailing text after the plan.
- Keyword matching is case-insensitive (`TABLE`, `from`, `Sort`, etc.); identifiers are case-sensitive.

---

## Query Headers

### `TABLE`

```sql
TABLE [WITHOUT ID] [expr [AS "Alias"]], ...
```

- With no field list: emits one `File` column (unless `WITHOUT ID`, which emits no columns).
- With an explicit field list: emits **only** those fields, in order. There is no implicit `file.name` column added before explicit fields.
- Column name is the alias if present, otherwise the expression text. Column type is inferred from the first non-null cell (falling back to text).

### `LIST`

```sql
LIST [WITHOUT ID] [expr [AS "Alias"]]
```

- Without `WITHOUT ID`, includes a `File` link column first; `WITHOUT ID` suppresses it.
- At most the first expression is used as the optional formatted column. Its column name is its alias or expression text.

### `TASK`

```sql
TASK
```

- Emits one row per matching task. Columns are `File` (link to the note) and `Task` (description text); a grouped task query adds a `Group` column and expands groups back to one task row per member.
- Task rows are described under [Task Rows](#task-rows).

### `CALENDAR`

```sql
CALENDAR [date_expr]
```

- Default date expression is `file.day`.
- Output columns are `day` (date) and `count` (number), bucketed by ISO calendar day in ascending order.
- Dates/datetimes are bucketed directly; text values are accepted if an ISO date can be extracted. Rows with other value types are skipped.

---

## Source (`FROM`)

| Source | Meaning |
| :--- | :--- |
| `#tag` | Notes tagged with `#tag` or a nested descendant tag |
| `"Folder"` | Notes inside the quoted folder (also accepts a full path string) |
| `[[Note]]` | Pages that link **to** the target note |
| `outgoing([[Note]])` | Pages the target note links **to** |
| `[[]]` | Empty link source — parses, but execution fails at runtime because it requires an origin note |

Combinators:

- `AND` or `&`
- `OR` or `|`
- `NOT`, prefix `!`, or prefix `-`
- Parentheses for grouping; prefix negations may chain.

```sql
FROM (#work OR #freelance) AND !"Archive"
FROM outgoing([[Index]]) AND -#private
```

---

## Clauses

### `WHERE <expr>`

Keeps rows whose expression is truthy.

### `SORT <expr> [ASC|DESC], ...`

- Default direction is `ASC`; `DESCENDING`/`ASCENDING` are accepted as aliases.
- Multiple comma-separated sort keys are allowed.
- Null sorts lowest in ascending order; comparison uses the shared typed value ordering.

### `GROUP BY <expr> [AS alias]`

- Partitions rows by a single expression; grouping is single-level.
- After grouping, each group is one row. Group context exposes:
  - `key` — the group value (alias, if given, also resolves to it).
  - `rows` — a list of page objects for the group's members (`rows.file.name`, `rows.rating`, etc.).
  - Bare field names (`rating`, `status`, etc.) are collected across members into a list, which aggregate functions such as `sum(...)`, `average(...)`, `min(...)`, `max(...)`, and `length(...)` can consume.
  - `file` with no further path resolves to the first group member's file object.
- `rows.file.name` and `rows.<field>` swizzle by indexing each item in the list.

### `FLATTEN <expr> [AS alias]`

- Evaluates the expression for each row. A list expands to one row per item; an empty list produces zero rows. Scalars are injected as a single value.
- The alias binds the flattened value for later clauses.
- The engine caps expanded working rows at **50,000** (`MAX_EXPANDED_ROWS`); exceeding the cap fails the query with an error.

### `LIMIT <n>`

- `n` is an unsigned integer; `0` is allowed and yields zero rows.
- `LIMIT` participates in written clause order, not as a mandatory final clause.
- `SORT ... LIMIT` can use a top-K path instead of sorting the entire row set.

---

## Expressions

### Literals

- Numbers, booleans (`true`/`false`), and `null`.
- Strings in single or double quotes with escapes `\n`, `\t`, `\r`, `\\`, and escaped quote characters.
- Dates: `YYYY-MM` or `YYYY-MM-DD`, optionally with `THH:MM[:SS[.mmm]]` and an optional `Z`, `±HH[:MM]`, or `[Area/City]` zone suffix. Calendar validity is checked; invalid dates fail parsing.
- Durations: literal forms or `dur(...)` (`dur("2 days")`, etc.).
- Links: `[[target]]`, `[[target|display]]`, `[[target#heading]]`, and embeds `![[...]]`.
- Tags: `#tag`.
- Lists `[a, b]` and objects `{ key: value }`.
- Lambdas: `(x) => x + 1`, `(a, b) => ...`.

### Date shorthands

Field resolution recognizes `today`, `now`, `yesterday`, `tomorrow`, `sow` / `start-of-week`, `eow` / `end-of-week`, `soy` / `start-of-year`, `eoy` / `end-of-year`, `som` / `start-of-month`, and `eom` / `end-of-month`. The `date()` constructor also accepts `today`/`now`/`yesterday`/`tomorrow`. There is no `this month`/`next month` token in DQL.

### Operators

| Category | Operators | Notes |
| :--- | :--- | :--- |
| Comparison | `=`, `==`, `!=`, `<`, `<=`, `>`, `>=` | `=` and `==` are equivalent |
| Membership | `in` | Left value is contained by the right collection/value |
| Arithmetic | `+`, `-`, `*`, `/`, `%`, unary `-` | `+` also concatenates strings/lists and merges objects, adds dates+durations and durations; `*` repeats text and scales durations (length cap 100,000); date subtraction yields a duration |
| Boolean | `AND`, `OR`, `NOT`, `!`, `&`, `\|` | `NOT` applies to the following comparison; `!` binds to the following atom |

Typed comparisons place `Null` lowest; values of different types compare by type name. Unsupported operations generally produce `Null` rather than aborting the query.

### Indexing and postfix access

- `a[0]`, `rows[0].file`, and dotted paths access list items and object keys.
- Dot segments after a call/expression become indexing; function calls are `name(args)`.
- Method syntax in `.base` expressions is lowered to shared functions (see [Bases Syntax](/docs/reference/bases-syntax)).

---

## Functions

Function lookup is case-insensitive. An unknown function returns `Null` (it does not abort the query). `if(condition, then, else)` is evaluated lazily by the evaluator. Function registry (`crates/basalt-tables/src/expr/functions/`):

| Group | Functions |
| :--- | :--- |
| Constructors / conversion | `object`, `list`/`array`, `date`, `escapehtml`, `file`, `random`, `dur`/`duration`, `number`, `string`, `tofixed`, `link`, `embed`, `elink`, `typeof`/`type` |
| Numeric / aggregate | `round`, `trunc`, `floor`, `ceil`, `min`, `max`, `sum`, `product`, `average`/`avg`/`mean`, `median`, `stddev`, `minby`, `maxby` |
| Predicates | `istruthy`, `istype`, `isempty`, `hastag`, `hasproperty`, `haslink`, `infolder` |
| Containment / extraction | `contains`, `basecontains`, `basecontainsany`, `basecontainsall`, `icontains`, `econtains`, `containsword`, `extract` |
| List operations | `sort`, `reverse`, `length`, `count`, `nonnull`, `firstvalue`, `all`, `any`, `none`, `join`, `filter`, `map`, `flat`, `slice`, `unique`, `reduce` |
| Text | `regextest`, `regexmatch`, `regexreplace`, `replace`, `lower`, `upper`, `split`, `startswith`, `endswith`, `padleft`, `padright`, `substring`, `truncate` |
| Utility / formatting | `default`/`ldefault`, `display`, `choice`, `hash`, `meta`, `striptime`, `dateformat`, `durationformat`, `currencyformat`, `localtime` |

Notes:

- `default`/`ldefault` is vectorized over lists (element-wise fallback for `null`).
- `contains` is Dataview-style; `basecontains*` are the Bases overloads (case-insensitive substring on text, membership on lists/canonical tags, key lookup on objects).
- `if` and `html` are special-cased in the evaluator/formula path; `html(...)` in Bases formulas is sanitized against scripts, event handlers, and `javascript:` URLs.
- There is no `now()` function in the registry. Use `date("now")` or the `now` field shorthand for the current datetime.
- `link`, `embed`, and `elink` construct link values from path/display arguments.

---

## Page Fields

Every page row exposes `file.*`, frontmatter keys directly by name, `tags`, and `links`. Frontmatter keys that contain dots can also resolve via their literal joined key.

### `file.*` fields

| Field | Value |
| :--- | :--- |
| `file.name` / `file.basename` | File name without its final extension |
| `file.fullname` | File name with extension |
| `file.path` | Vault-relative path |
| `file.folder` | Containing folder (empty at vault root) |
| `file.ext` | Extension without the dot |
| `file.link` | Link value to the file |
| `file.tags` / `file.etags` | List of tags as `#tag` strings |
| `file.outlinks` / `file.links` | List of outgoing link target strings |
| `file.embeds` | List of embedded targets |
| `file.day` | Date from an ISO `YYYY-MM-DD` filename prefix, else frontmatter `date` or `day` |
| `file.frontmatter` | Object of frontmatter properties |
| `file.size` | Size in bytes when available; can be `Null` on the DQL fast path if size was not materialized |
| `file.mtime`, `file.ctime` | DateTime timestamps (UTC seconds when available; `Null` otherwise) |
| `file.mday`, `file.cday` | Date-only versions of the same timestamps |
| `file.backlinks` | List of backlink paths when the row was enriched (Bases does this lazily); DQL page rows may return an empty list |
| `file.inlinks`, `file.lists`, `file.tasks`, `file.aliases` | Currently resolve to `Null` in field resolution — these are **not implemented** as DQL page fields |

Additional notes:

- `this` in DQL resolves to the current row; in Bases it resolves to the `.base` document.
- `tags` at page scope returns `#tag` strings.
- `section` inside task rows is an object with `display`, `path`, `subpath`, and `type` (`header` or `file`).

---

## Task Rows

`TASK` materializes one synthetic row per task, then runs the same WHERE/SORT/GROUP BY/FLATTEN pipeline as page queries. Task fields are merged with note frontmatter; task keys win over frontmatter, and inline fields written on the task line override the task's signifier-derived fields.

| Field | Value |
| :--- | :--- |
| `text`, `description` | Task description without signifiers |
| `task` | `true` checkbox |
| `annotated` | `true` when the task line has inline fields |
| `status` | Wire name: `todo`, `in_progress`, `on_hold`, `done`, `cancelled` |
| `checked` | `true` for any status other than `todo` |
| `completed` | `true` only for `done` |
| `fullyCompleted` | `true` when the task and all nested subtasks are complete |
| `priority` | `highest`, `high`, `medium`, `none`, `low`, `lowest` |
| `line` | 1-based source line |
| `path` | Note path |
| `section` | Section object described above |
| `tags` | List of `#tag` strings from the task line |
| `outlinks` | Always an empty list in current task rows |
| `created`, `due`, `completion`, `start`, `scheduled` | Dates from the corresponding signifiers (`completion` is the done date); omitted when an inline field with the same name overrides them |
| `recurrence` | Rule text when present |
| `id` | Task ID when present |

Limits:

- `dependsOn` appears in the task-key reservation list but is not currently emitted as a task-row field by `task_fields`.
- `outlinks` is empty, and `backlinks`/`embeds` on task rows come from the page row rather than a task-line link scan.
- Note frontmatter values fill in keys the task row does not own; task-line inline fields have highest precedence.

---

## Engine Limits

- Maximum expression nesting depth: **96** (`MAX_EXPR_DEPTH`); deeper expressions fail parsing.
- Maximum expanded working rows after `FLATTEN`: **50,000** (`MAX_EXPANDED_ROWS`).
- Unknown functions resolve to `Null`; unsupported operations generally resolve to `Null` rather than raising.
- A single malformed page can produce a row error rather than emptying the whole result set; query-level syntax errors still fail the query.

## Related Reference

- [Bases Syntax](/docs/reference/bases-syntax) — YAML `.base` config and Bases-specific expression lowering.
- [Task Queries](/docs/reference/task-queries) — the separate ` ```tasks ` block language and engine.
- [DQL guides](/docs/guides/dql/overview) — task-oriented narrative docs.

