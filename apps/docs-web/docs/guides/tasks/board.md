---
sidebar_position: 3
---

# Task Board

:::warning Not shipped in this build
Basalt does **not** currently ship a dedicated Task Board view. There is no `Tasks: Open board view` command, no task-board dock view, no board columns/filter bar, and no `tasksBoardColumns` setting. A task board is described as planned/deferred work in ADR-040; older references to it should not be treated as current behavior.
:::

If you need a visual board today, use one of the shipped alternatives below.

## Alternative 1: A Bases Task Board

[Bases](../bases.md) can use inline tasks as rows (`source: tasks`) and render a `kanban` view grouped by a task property:

```yaml
source: tasks
views:
  - name: Task board
    type: kanban
    filters:
      and:
        - 'status != "done"'
    groupBy:
      property: status
      direction: ASC
    order:
      - description
      - status
      - priority
      - due
      - file.name
```

- Each card is a task row from your vault; opening a row lands on its task line.
- Dragging a card to another column changes the grouped property on that task (for example `status`), provided the property is writable in the Bases catalog.
- Task properties supported by the Bases mutator include `description`, `status`, `priority`, `due`, `scheduled`, `start`, `created`, `recurrence` and `tags`.
- Filters, sorting, grouping, search, summaries and view configuration are the same Bases controls described in the [Bases guide](../bases.md).

Board behavior follows Bases rules: the board shows the loaded result window (`limit` and view paging apply), and automatic date stamping settings are not wired in the task runtime yet (see [Task Settings](./settings.md)).

## Alternative 2: Markdown Kanban Boards

[Kanban Boards](../kanban.md) are native `.kanban.md` board notes. Their cards are Markdown checklist lines inside lanes (`##` headings), so they can hold task-style signifiers and tags and appear to the task scanner, but lanes are independent of the task status field. Moving a card between lanes edits the Kanban board file; it does not rewrite a task's checkbox status.

## Alternative 3: Interactive Task Query Blocks

A `tasks` query block can group and toggle tasks directly in a note without leaving Markdown:

````markdown
```tasks
not done
group by status
sort by urgency
```
````

See [Querying Tasks](./querying.md) for the supported filters, sorting, grouping and live interactions.
