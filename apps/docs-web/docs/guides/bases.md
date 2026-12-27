---
sidebar_position: 10
---

# Bases

Bases give you a native database-style view over plain Markdown, YAML frontmatter, inline `key:: value` fields, and inline tasks. A `.base` file is a small YAML document that lives in your vault next to your notes — there is no external database file, and your notes remain the source of truth.

The engine runs in native Rust (`crates/basalt-bases`): it evaluates filters and formulas, sorts and groups rows, applies summaries, and returns one page to the renderer. Toolbar edits are Rust-owned typed config patches (`BaseConfigPatch`), so unknown keys, key order and comments survive edits.

---

## Creating a Base

- Run **Create new base** (`bases:create`) from the command palette, or
- Create any file ending in `.base` in your vault.

Open the `.base` file like a note to mount its native Bases view.

## Views

Each base can define one or more views. Switch views from the toolbar view switcher and use **Configure view** to rename, duplicate or delete a view (the last view cannot be deleted) and change its layout type:

| Type | Use it for |
| :--- | :--- |
| `table` | Spreadsheet-style grid with columns, summaries and grouping |
| `cards` | Visual card grid with cover images and property chips |
| `list` | Compact rows for scanning many notes |
| `kanban` | Columns grouped by a property — drag cards between columns to change the property |

Layout-specific options are stored in the view's data bag and edited in the view configuration. Supported controls include card/row options such as `cardSize`, `image`, `imageFit`, `imageAspectRatio`, table `rowHeight`, and view `limit`. Unknown view options are preserved.

The toolbar provides view search, filter / group / sort controls, property visibility and ordering, view configuration, **New** item creation, and a menu with **Refresh**, **Export CSV** and **Open source**.

## Row Sources

- `source: files` (default) — notes and vault assets as rows.
- `source: tasks` — one row per inline task across your vault. Task rows can be edited through the supported task properties (for example status, priority, due, scheduled, start, recurrence and tags); opening a row lands on its task line.

A view can override the top-level row source with its own `source`.

File rows also expose derived task counts — `tasks.total`, `tasks.done` and `tasks.open` — computed from the note's inline tasks and marked read-only. Frontmatter of the same name wins on collision. Task rows can also read task-line inline fields.

## Example `.base` File

```yaml
filters:
  and:
    - 'file.inFolder("Projects")'
    - 'status != "done"'
formulas:
  score: 'rating * 2'
summaries:
  customAverage: 'values.mean().round(3)'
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
  - name: Project cards
    type: cards
    groupBy:
      property: status
      direction: ASC
```

Top-level keys include `filters`, `formulas`, `properties`, `summaries`, `source` and `views`, plus the preserved creation hints `newItemFolder` and `newItemTemplate`. Each view supports `type`, `name`, `source`, `filters`, `order`, `sort`, `groupBy`, `groupOrder`, `limit`, `summaries` and per-view layout options (such as `cardSize`, `rowHeight`, `image`, `imageFit`).

Sort and group directions are `ASC` or `DESC` (case-insensitive on read; patches write uppercase). `properties` maps property ids to display metadata such as `displayName`.

## Filtering, Formulas, Summaries & Grouping

- **Filters** are YAML either as a single expression string or a single-key object with `and`, `or`, or `not`. `not` is NOR (false when any child is true). Expressions use the shared DQL expression language — for example `file.hasTag("book")`, `file.hasProperty("rating")`, `file.inFolder("Reading")`, `file.hasLink("Textbook")`, `status != "done"` and `formula.ppu > 5`.
- **Formulas** are named expressions evaluated in dependency order. Results are available to columns, filters, sorts and grouping as `formula.<name>`. Circular references and invalid formula expressions are rejected/reported rather than looping.
- **Summaries** compute per-column footer values in the configured column summaries. Built-ins include `Empty`, `Filled`, `Unique`, `Sum`, `Average` (alias `Mean`), `Min` (`Earliest`), `Max` (`Latest`), `Range`, `Median`, `Stddev`, `Checked`, `Unchecked` and `Count`. You can also define custom summary formulas at top level (`summaries:`) over the column's `values` list, for example `values.mean().round(3)`.
- **Grouping** is single-level: rows are grouped by one property or expression with an explicit direction. Group keys use typed equality (a text `"2024"` and a date in 2024 are different groups). Groups sort by their key or `groupOrder` (which can also select/order a subset of group values; `[]` hides all groups). `limit` is applied **before** grouping.
- **Paging**: Rust returns one page per query, default 100 rows and hard-capped at 500. The UI loads continuous 120-row windows as you scroll, so large views do not materialize every row.

## Editing Properties

Direct cell editing lives in the table layout; kanban cards can also be dragged between groups to change the grouped property. Edits flow through the Rust property mutator and update the underlying note or task, with undo/redo in the property controller:

- **File rows** edit frontmatter properties and note-body inline `key:: value` fields. Edits preserve unrelated keys, comments and non-target bytes; clearing a property removes it.
- **Task rows** edit the checkbox line through the canonical task serializer, preserving signifiers the cell does not name, and can edit task-line inline fields. Supported writable task fields include `description`, `status`, `checked`/`completed`, `priority`, `due`, `created`, `start`, `scheduled`, `completion`, `recurrence` and `tags`.
- **Read-only or derived fields** (`file.*`, `formula.*`, `tasks.total|done|open`, task internals such as `line`, `path`, `id`, `dependsOn`, `fullyCompleted`) are refused and reported rather than silently ignored.
- **Stale-line guards**: task-row mutations require the projected line description; if the line shifted or changed on disk, the edit is skipped instead of rewriting the wrong task.
- **Undo/redo**: the editor controller keeps a 50-entry history of keyed property mutations. `Ctrl/Cmd+Z` undoes and `Shift+Ctrl/Cmd+Z` redoes when focus is outside text inputs; undo/redo refuses if the cell was modified elsewhere since the edit.
- **Range actions**: table selections support copy, paste and clear across ranges. Missing rows are loaded first; unloadable rows or ineligible cells are skipped with a notice.

## Limits and Current Caveats

- Grouping is single-level; nested `groupBy` is not supported.
- CSV export writes the **currently loaded result rows and columns** to `<view>.csv`; it is a snapshot of the loaded page/window rather than a server-side full export.
- `+ New` creates an untitled note with folder/properties derived from the view's filters (`newItemFolder` overrides the derived folder; equality, tag, property, `contains`, and folder filters can contribute properties). It reports when the new note does not match the filters or when some filter parts could not be interpreted. `newItemTemplate` is preserved in the file but not yet applied when creating a new item.
- Direct cell editing and range copy/paste/clear are table features; cards and list views are for browsing, while kanban supports drag-to-group property changes.

## Related

- [DQL overview](./dql/overview.md) — the shared query/expression syntax
- [DQL execution](./dql/execution.md) — push-down, projection and top-K
- [ADR-0131](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/native-features/0131-rust-owned-base-config-patches.md) — Rust-owned config patches
