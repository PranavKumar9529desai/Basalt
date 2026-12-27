---
title: "Properties"
description: "Typed note and task metadata from YAML frontmatter, inline key:: value fields, the Properties panel and task fields."
section: guides
archetype: guide
order: 2
group: "Writing & Notes"
---
Properties are typed metadata attached to notes and tasks. Basalt supports two
sources:

- **Frontmatter** — YAML between `---` fences at the top of a Markdown note.
- **Inline fields** — `key:: value` pairs written in note prose or on task
  lines.

Both are queryable in Bases and DQL. Frontmatter is edited through the editor's
Properties panel or Bases table cells; inline fields are edited through Bases
table cells.

---

## Frontmatter and the Properties Panel

A frontmatter block looks like:

```yaml
---
title: Design notes
status: in-progress
rating: 4
reviewed: true
due: 2026-08-14
tags:
  - project/alpha
aliases: [Design, Architecture]
---
```

In Live Preview and Reading View, Basalt replaces the raw YAML block with a
collapsible **Properties** panel. Collapse state is remembered per note. In
source mode the block remains raw YAML.

Each row shows an icon and a typed editor:

| Value type | Editor |
| :--- | :--- |
| Text | Text input |
| Number | Numeric input |
| Checkbox | Checkbox |
| Date / date-time | Native date or date-time input |
| List | Removable chips plus an **add…** field |
| Link | Text input holding a link value |
| Null | Input with an `Empty` placeholder |

`tags` and `aliases` list fields offer vault autocomplete (tags by prefix,
aliases from existing link names). `Enter` on a list input adds a chip; each
chip has an `✕` button to remove it.

- **+ Add property** opens key and value fields. `Enter` in the key moves to
  the value; `Enter` in the value adds the property. An empty new value becomes
  null; other values are inferred as numbers, booleans, links, or text.
- Editing an existing key renames it in place when the key field blurs or
  receives `Enter`.
- Editing a value preserves its existing type where possible.
- Edits are surgical span edits in the Markdown document. They preserve the
  rest of the YAML block — comments, key order, quoting, and CRLF/LF line
  endings. Adding a property to a note without frontmatter creates the `---`
  block; adding to an existing block inserts before its closing fence.
- Malformed YAML declines the interactive panel and stays editable as raw
  YAML. Row diagnostics mark malformed entries.
- Properties panel edits are normal editor transactions and undo through the
  editor's history.

Removing an entire frontmatter key is done in source mode or raw Markdown;
the panel exposes key renaming and list-item removal.

The YAML parser is Basalt's Rust/WASM frontmatter parser, not a JavaScript YAML
re-serializer, so untouched bytes are not reformatted.

## Inline Fields

Write inline fields directly in note text:

```markdown
status:: active
owner:: [[Maya]]
[priority:: high]
(due:: 2026-09-01)
- [ ] Ship review due:: 2026-09-05 priority:: high
```

- Bare `key:: value`, bracketed `[key:: value]`, parenthesized
  `(key:: value)`, and list/task prefixes are recognized.
- Emphasis or backtick wrappers around the key are stripped in supported
  positions.
- Fenced code blocks and inline code are ignored.
- Keys may contain letters, digits, spaces, `_`, and `-`. Lookup is
  case-insensitive and normalizes whitespace runs in keys to hyphens.
- Repeating a key produces a list value in document order.
- If a frontmatter key and an inline field collide, frontmatter wins for the
  file row.
- On a task line, inline fields override signifier-derived values (for example,
  a `due::` inline field) and are parsed by the task scanner. Inline fields in
  ordinary note body become file properties.

Both note-body inline fields and task-line inline fields appear in the Bases
property catalog alongside frontmatter properties, with the same typed
editors. Task-line inline fields appear in the Task group of task bases;
note-body inline fields appear as properties on file rows.

## Editing Properties in Bases

Bases table cells (and property pickers) edit values through the Rust property
mutator and write them back to the source document while preserving unrelated
bytes and line endings. See [Bases](/docs/guides/bases) for table and view behavior.

### Write-back targets

When you edit a cell, Basalt resolves the target in a fixed order:

- **File row:** exact frontmatter key → note-body inline field → create or
  update a frontmatter key.
- **Task row:** task-line inline field (including signifier overrides) →
  built-in task grammar serializer → containing note's frontmatter.

Clearing a value removes the key or clears it according to the target format.
List add/remove operations are supported. Task-line mutations carry an expected
line guard; if the task line shifted since it was loaded, the edit is refused
instead of modifying the wrong line. Replacing a list with a multi-item set and
control characters are rejected.

### Undo and redo

Bases property edits carry target-tagged undo payloads (`frontmatter`,
`inlineBody`, or `inlineTask`). With focus outside a text input:

- `Cmd/Ctrl+Z` undoes the last property edit.
- `Cmd/Ctrl+Shift+Z` redoes it.

The history holds up to 50 edits and reverses multi-cell batches in reverse
order. Redo guards against text that changed after the undo, and undo refuses
when the property was modified elsewhere with a notice such as `Cannot undo
"status" on note: property was modified elsewhere.` Undoing an edit that
cleared an inline field restores the inline field, not a new frontmatter key.
Because frontmatter-panel edits go through the editor transaction, they use the
editor's undo history instead.

`file.tags` is the editable file-property exception. Editing it updates
frontmatter tags, and Basalt reports when a note also has read-only inline
`#tag` tokens in its body: `Updated frontmatter tags (N notes also contain
read-only inline #tags in the note body).`

---

## Built-in, Derived, and Read-only Properties

| Group | Fields | Editing |
| :--- | :--- | :--- |
| File metadata | Name, path, folder, extension, size, created/modified dates, links, backlinks, embeds | Read-only |
| File tags | `file.tags` | Editable (frontmatter tags) |
| File task aggregates | `tasks.total`, `tasks.done`, `tasks.open` | Read-only, derived once tasks are discovered |
| Task fields | `description`, `status`, `due`, `priority`, `tags`, `created`, `start`, `scheduled`, `completion` (Completed date), `recurrence`, `completed` (Done) | Editable |
| Task checked marker | `checked` | Editable boolean mapped to Done/Todo |
| Task derived | `fullyCompleted` | Read-only (derived from subtasks) |
| Task internals | `line`, `path`, `task`, `annotated`, `outlinks`, `section`, `id`, `dependsOn` | Read-only |
| Formula results | `formula.*` | Read-only |

Read-only edits are refused with `Property "<id>" is read-only and cannot be
edited.` Folder rows and unknown rows are refused as well; skipped or refused
cells are summarized in a notice. Task-only fields are rejected on a Files
source except shared names such as `status`, `priority`, and `tags`; file-only
aggregates are rejected on a Tasks source.

## Querying Properties

Frontmatter and inline fields participate in Bases columns, filters, sorts,
grouping, summaries, and formulas, and in DQL expressions. Use the property key
directly (`status`, `priority`, `owner`) or built-in names such as `file.*`,
`tasks.*`, and `formula.*` where applicable. See [Bases](/docs/guides/bases) and
[DQL overview](/docs/guides/dql/overview).

Tag values from frontmatter and body are also available to vault search with
`tag:` queries; see [Search](/docs/guides/search#tag-filters).

## Current Limitations

- Inline fields are edited in Bases table cells and property pickers. They are
  not yet structured editors in the Properties panel or raw Markdown editor;
  of course their text remains editable as ordinary Markdown.
- Inline-field write-back supports scalar values and list add/remove, but not
  multi-item list replacement, quoting/escaping inline values, or byte-exact
  undo of delimited inline tokens and adjacent prose spacing.
- Properties exist in the editor and Bases, not as a separate side-dock panel.

## Related

- [Editor](/docs/guides/editor) — Properties panel, editing modes and formatting
- [Bases](/docs/guides/bases) — editable property columns, filters, formulas and undo
- [DQL overview](/docs/guides/dql/overview) — query properties with DQL expressions
- [Bases syntax reference](/docs/reference/bases-syntax) — `.base` configuration reference
- [Keybindings reference](/docs/reference/keybindings) — property and command shortcuts

