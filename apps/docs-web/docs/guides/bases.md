---
sidebar_position: 10
---

# Bases

Bases give you a native database-style view over plain Markdown and YAML
frontmatter. A `.base` file is a small YAML document that lives in your vault
next to your notes — there is no external database file, and your notes remain
the source of truth.

The engine runs in native Rust (`crates/basalt-bases`): it evaluates filters
and formulas, sorts and groups rows, applies summaries, and returns one page to
the renderer. Toolbar edits are Rust-owned typed config patches, so unknown
keys and key order survive edits (`ADR-0131`).

---

## Creating a Base

- Run `Create new base` (`bases:create`) from the command palette, or
- Create any file ending in `.base` in your vault.

Open the `.base` file like a note to mount its native Bases leaf.

## Views

Each base can define one or more views. Switch views from the toolbar; supported
layout types:

| Type | Use it for |
| :--- | :--- |
| `table` | Spreadsheet-style grid with columns, summaries and grouping |
| `cards` | Visual card grid with cover images and property chips |
| `list` | Compact rows for scanning many notes |
| `kanban` | Columns grouped by a property — drag cards to change the property |

The toolbar also offers: view search, filter / group / sort controls, property
visibility and order, view configuration, **New** item creation, refresh, and
**Export CSV** for the current query result.

## Row Sources

- `source: files` (default) — notes and assets in the vault.
- `source: tasks` — tasks across your vault as rows. Task bases can be edited
  through the supported task properties (for example status and priority), and
  opening a row lands on its task line.

A view can override the top-level row source.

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

Top-level keys include `filters`, `formulas`, `properties`, `summaries`,
`source` and `views`. Each view supports `type`, `name`, `source`, `filters`,
`order`, `sort`, `groupBy`, `groupOrder`, `limit`, `summaries` and per-view
layout options (such as `cardSize`, `rowHeight`, `image`, `imageFit`).

## Filtering, Formulas, Summaries & Grouping

- **Filters** use the same expression language as DQL — for example
  `file.hasTag("book")`, `file.inFolder("Reading")`, `status != "done"` and
  `formula.ppu > 5`, combined with `and`, `or` and `not`.
- **Formulas** are named expressions evaluated in dependency order; results are
  available to columns, filters, sorts and grouping as `formula.<name>`.
- **Summaries** compute per-column footer values such as `Average`, `Sum`,
  `Min`, `Max`, `Range`, `Filled`, `Unique`, `Checked`, `Unchecked`. You can
  also define custom summary formulas over the `values` list.
- **Grouping** splits results into sections by any property, with an explicit
  direction and optional group order.

## Editing Properties

Edit supported cells directly in the table, or use property pickers (status,
date presets, tags, priority and other typed values). Edits flow through the
Rust property mutator and update the underlying note/task, with undo support in
the editor controller. Read-only or derived fields are refused rather than
silently ignored.

## Related

- [DQL overview](./dql/overview.md) — the shared query/expression syntax
- [DQL execution](./dql/execution.md) — push-down, projection and top-K
- [ADR-0131](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/native-features/0131-rust-owned-base-config-patches.md) — Rust-owned config patches
