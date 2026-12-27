---
title: "Bases Syntax Reference"
description: "Reference for the .base YAML configuration file consumed by crates/basalt-bases — filters, formulas, summaries, views and validation."
section: reference
archetype: reference
order: 4
group: "Reference"
---
Reference for the `.base` YAML configuration file consumed by `crates/basalt-bases` and the native Bases views. A `.base` file is a plain YAML document in the vault; it is not a Markdown note and is not indexed into the graph or full-text search (it is openable, linkable, and appears in the switcher). See [Bases guide](/docs/guides/bases) for workflow narrative.

---

## Minimal Document & Defaults

An empty file (or a document with missing/null/empty `views`) behaves as a single view:

```yaml
# Defaults:
views:
  - name: Default view
    type: table
```

- `views` must be an array when present; each view requires string `name` and `type`.
- Supported view types (case-insensitive): `table`, `cards`, `list`, `kanban`. Any other type fails the query (`unsupported view type`). All four types run the same Rust filter/sort/group/summary pipeline; the renderer chooses the layout.
- Top-level row source defaults to `files`; a view may override it.

### Top-level keys

| Key | Shape | Purpose |
| :--- | :--- | :--- |
| `views` | array | Ordered views; first is the default. |
| `filters` | expression string or filter object | Global filter ANDed with every view's filter. |
| `formulas` | map `name: expression string` | Named computed properties exposed as `formula.<name>`. |
| `properties` | map property id → object | `displayName` sets the column/formatted label; other keys are preserved. |
| `summaries` | map `name: expression string` | Custom summary formulas over `values`. |
| `source` | `files` or `tasks` | Default row source. |
| `display` | map property id → string | Legacy display-name map, migrated into `properties.<id>.displayName` (explicit `properties` wins). |
| `newItemFolder` | string | Recognized new-item destination hint. |
| `newItemTemplate` | string | Recognized new-item template hint. |

Unknown top-level keys are preserved verbatim. Serialization writes unknown keys first, then named keys in a fixed order; property ids are de-canonicalized (`note.x` → `x`, except the `file`, `formula`, and `note` namespaces) so a parse → serialize → parse cycle reaches a fixed point after the first write.

---

## Views

Each view supports:

| Key | Shape | Behavior |
| :--- | :--- | :--- |
| `name` | string (required) | View name; must be unique in the document for add/rename operations. |
| `type` | string (required) | `table`, `cards`, `list`, `kanban` (case-insensitive). |
| `source` | `files` / `tasks` | Overrides top-level source for this view. |
| `filters` | filter string/object | ANDed with the top-level filter. |
| `sort` | array of `{ property, direction }` | Ordered sort keys; `direction` is `ASC` or `DESC` (case-insensitive), default `ASC`. |
| `groupBy` | `{ property, direction }` | Single-level grouping; `direction` default `ASC`. |
| `groupOrder` | array of scalar group values | Listed groups appear first in that order; unlisted groups follow in normal group order. An empty array (`[]`) hides all groups and rows. |
| `order` | array of property ids | Column order. Omitted properties use catalog/default ordering. |
| `limit` | non-negative integer | Maximum rows before grouping; `0` or omitted means no limit. Applied before grouping. |
| `summaries` | map column id → summary name | Per-column summary selection. |
| other keys | any | Per-view layout data-bag preserved verbatim and returned to the renderer. |

### Layout data-bag options

Recognized by the native renderer (unknown keys still round-trip):

- **cards**: `cardSize` (number 120–480, default placeholder 240), `image` (property id for cover), `imageFit` (`cover` / `contain`), `imageAspectRatio` (number 0.25–3, default 1), `limit`.
- **table**: `rowHeight` (`short`, `medium`, `tall`, `extratall`), `limit`.
- **list** and **kanban**: `limit`.
- Persisted UI state also includes column-width data such as `columnSize` (map column id → width); it is kept in the view's data bag.

### Example

```yaml
filters:
  and:
    - 'file.inFolder("Projects")'
    - 'status != "done"'
formulas:
  score: 'rating * 2'
  label: 'if(formula.score >= 8, "high", "low")'
properties:
  status:
    displayName: Status
summaries:
  customAverage: 'values.mean().round(3)'
source: files
views:
  - name: Projects
    type: table
    limit: 50
    order:
      - file.name
      - status
      - rating
      - formula.score
    sort:
      - property: formula.score
        direction: DESC
    summaries:
      rating: Average
      formula.score: Sum
    rowHeight: medium
  - name: Project cards
    type: cards
    groupBy:
      property: status
      direction: ASC
    cardSize: 260
    image: cover
    imageFit: cover
    imageAspectRatio: 1.5
```

---

## Filters

A filter value is either:

1. A **string expression** parsed by the shared DQL expression parser, or
2. A **filter object** with exactly one key:
   - `and: [filter, ...]` — true when all children are true (empty `and` is true)
   - `or: [filter, ...]` — true when any child is true (empty `or` is false)
   - `not: [filter, ...]` — **NOR**: false when any child is true; true when none are true (empty `not` is true; a single child behaves like negation)

A filter object with more than one key or an unknown conjunction fails validation. Top-level `filters` and per-view `filters` are combined with AND.

### Bases expression lowering

Expressions use the shared DQL grammar with these Bases transforms before evaluation:

- `note.x` de-canonicalizes to `x` for plain note properties; `note.file`, `note.formula`, and `note.note` keep their namespace.
- `file.hasTag("x")`, `file.hasProperty("x")`, `file.hasLink("x")`, and `file.inFolder("x")` lower to the named predicate functions `hastag`, `hasproperty`, `haslink`, and `infolder`.
- Other property method calls desugar to functions with the receiver as the first argument: `price.toFixed(2)` → `tofixed(price, 2)`, `tags.contains("x")` → `basecontains(tags, "x")`.
- `contains`, `containsAny`, and `containsAll` route to Bases overloads (`basecontains`, `basecontainsany`, `basecontainsall`): case-insensitive substring on text, membership on lists with canonical tag matching, and key lookup on objects.
- The shared function registry, operators, literals, lambdas, and date/duration support from [DQL Syntax](/docs/reference/dql-syntax) are available.
- `if(condition, then, else)` is lazy. `html(...)` is available in formula evaluation and is sanitized against scripts, event-handler attributes, and `javascript:` URLs.
- There is no `now()` function in the registry; use `date("now")` or date shorthands where needed.

`this` in filters and formulas resolves to the `.base` file's own page row (path, backlinks, and file metadata of the base document).

---

## Formulas

`formulas` maps names to expression strings.

- Formulas are compiled and topologically ordered by dependencies on other `formula.<name>` references. A cycle is a compile error and rejects the query/config patch (for example `circular formula reference involving: ...`).
- Evaluated values are bound under `formula.<name>`; filters, columns, sorting, grouping, and other formulas read them through that namespace (for example `formula.score`). `note.formula.<name>` remains a namespace-preserving spelling.
- Unresolved formula references evaluate to `null`.
- Formula runtime depth is bounded (`MAX_FORMULA_EVAL_DEPTH = 32`).
- The `html()` sanitizer applies when a formula contains an `html` call; other formulas evaluate through the normal shared evaluator.
- `this` inside formulas is the base document's row.
- Formula errors are surfaced as query errors in the main config/query path; config patches validate formulas before writing.

---

## Properties & Editing

- `properties.<property>.displayName` sets the rendered column label. Unknown keys inside a property object are preserved.
- A property descriptor carries an `editable` flag; write edits go through the Rust property mutator rather than mutating YAML/notes in the renderer.
- Existing file/task properties are discovered and typed (`Text`, `Number`, `Date`, `Bool`, `Link`, `List`, `Other`); vault-wide frontmatter properties are added to the catalog dynamically.

### File source catalog (`source: files` / default)

Rows come from notes plus indexed assets. Assets have no frontmatter/tasks and still appear as file rows. Built-in `file.*` properties include:

`file.name`, `file.file` (link identity), `file.basename`, `file.fullname`, `file.path`, `file.folder`, `file.ext`, `file.link`, `file.size`, `file.ctime`, `file.mtime`, `file.cday`, `file.mday`, `file.tags` (editable), `file.links`, `file.backlinks`, `file.embeds`.

Derived per-file task aggregates are added to file rows unless real frontmatter already defines the same key: `tasks.total`, `tasks.done` (status is `done`), `tasks.open` (`total - done`).

`file.backlinks` is computed lazily only when the selected view/config references `backlinks` or `file.file`, which avoids the reverse-link map for bases that do not ask for it.

### Task source catalog (`source: tasks` / `source: tasks` on a view)

Rows are task rows with task fields merged with their note's frontmatter. Main task properties:

- Editable: `description` (label "Task"), `status`, `due`, `priority`, `tags`, `created`, `start`, `scheduled`, `completion`, `recurrence`, `completed`, `checked`.
- Read-only/derived: `fullyCompleted`.
- Advanced/internal task fields (such as `line`, `path`, and inline fields) are available in the catalog.
- The derived `tasks.total` / `tasks.done` / `tasks.open` aggregates are added to file-source rows (one task row per task for task-source views).

---

## Summaries

Top-level `summaries` defines custom formulas evaluated over a `values` list for the column:

```yaml
summaries:
  customAverage: 'values.mean().round(3)'
```

Per-view `summaries` maps a property/column id to a summary name. Built-in summary names (case-sensitive as written here) are:

| Names | Behavior |
| :--- | :--- |
| `Empty`, `Filled`, `Unique` | Count null/empty/empty-list values, non-empty values, and distinct values (`type:to_text` identity) |
| `Checked`, `Unchecked` | Boolean counts over non-empty values |
| `Average` / `Mean`, `Min` / `Earliest`, `Max` / `Latest`, `Median`, `Stddev`, `Sum` | Numeric/typed aggregates |
| `Count` | Count of non-empty values |
| `Range` | Numeric max − min; **date ranges currently yield `Null`** because the wire type cannot carry a duration |

An unknown summary name with no matching top-level custom formula falls back to `null` for that column. Empty/filled treat `Null`, empty string, and empty list as empty.

---

## Sorting, Grouping & Limits

- If a view has no explicit `sort` entries, the default is **`file.name ASC`**. Legacy `manual` sort entries are dropped during parsing.
- Sort direction accepts `ASC`/`DESC` case-insensitively; omitted direction is `ASC`.
- Final tie-breaking is deterministic by row path.
- `limit` is applied after filtering/sorting and **before grouping**. `0`/omitted means no limit. Query pagination separately defaults to 100 rows per page with a 500-row page ceiling.
- Grouping is **single-level**. Group identity includes value type (`type:to_text`) so `"2024"` and a numeric/date value do not collide. The display label is the value's text; `null` yields an empty label.
- `groupOrder` matches scalar YAML values by typed identity. `groupOrder: []` suppresses every group/row. Listed groups come first in listed order; unlisted groups follow using `groupBy.direction` and tie-break by group id.
- Rows inside each group retain the view's sorted order.

---

## Limits & Format Notes

- `.base` supports `table`, `cards`, `list`, and `kanban`; it is not part of the closed Markdown/DocumentKind surface. It is linkable and appears in the switcher but is excluded from graph and full-text indexing.
- The root document must be a YAML mapping (or empty). Invalid YAML, wrong types (`views` not array, `sort` not array of objects, `limit` negative/non-integer, filter objects with multiple keys), and invalid formulas fail with a config/shape error.
- Unknown keys and view data-bag options survive edits, but only known keys affect query semantics.
- Formula cycles fail compilation; per-cell formula evaluation errors are bounded by the recursion limit and runtime evaluator behavior.
- No `now()` function exists in the shared function registry; `html()` is only sanitized in the Bases formula path.

## Related Reference

- [DQL Syntax Reference](/docs/reference/dql-syntax) — shared expression grammar, literals, operators, and function registry.
- [Settings Reference](/docs/reference/settings) — vault/app settings including calendar and task settings.

