---
title: "Search"
description: "How Basalt's native Rust full-text search and quick switcher combine, with query syntax, ranking, filters and Find & Replace."
section: guides
archetype: guide
order: 6
group: "Views & Workflows"
---
Basalt combines two native Rust engines:

- **Tantivy** full-text search with BM25 ranking for vault content.
- **Nucleo** fuzzy matching for opening files by name or path.

In-note **Find & Replace** is also built into the editor. This page covers the
Quick Switcher, vault search, query syntax, and in-note find and replace.

---

## Quick Switcher

Press `Cmd/Ctrl+O` (or run **Quick Open File**) to open a fuzzy file switcher
over vault paths. Results are capped at 20 rows and ranked by Nucleo; an empty
query prioritizes recent files.

| Key / action | Result |
| :--- | :--- |
| `Enter` | Open the selected file |
| `Cmd/Ctrl+Enter` | Open in a new tab |
| `Cmd/Ctrl+Alt+Enter` | Open in a new split |
| `Shift+Enter` | Create a new note when no Markdown note matches |
| `Tab` | Fill the path or continue to the next completion stage |
| Middle-click | Open in a new tab |
| `Esc` | Close the switcher |

A **Create new note** row is offered when the typed name does not match an
existing note.

## Vault Search

Press `Cmd/Ctrl+Shift+F` (or run **Search Vault**) for the search overlay, or
open **Search** in the left dock from the ribbon or command palette.

- The overlay shows results on the left and a rendered reading-mode preview of
  the selected match on the right.
- The dock view holds up to 100 results and adds sorting (relevance, name
  ascending/descending, match count), collapse/expand files, a **Show more
  context** toggle, **Copy results** (`- [[title]] (N matches)` per note), and
  **Bookmark search**.
- The overlay holds up to 20 results and supports `↑`/`↓` to move, `Enter` to
  open, `Cmd/Ctrl+Enter` to open in a split, and `Esc` to clear or close.
- Content queries require at least two characters. Results refresh as vault
  files change, and stale previews are evicted when their note changes.

Search indexes Markdown notes and leaf types with typed matches: drawings
(text extraction), canvas, Kanban, calendar, PDF and Office text, and plugin
leaves. Result rows show a type badge such as `CANVAS` or `PDF`; `.base` files
are openable and linkable but are not full-text indexed.
Clicking a match opens the note at its line, heading, block, card, or other
typed anchor.

### Search options

Three toggles sit beside the search input and apply immediately to both the
overlay and the dock:

| Toggle | Effect |
| :--- | :--- |
| `Aa` — **Match case** | Requires matching letter case |
| `W` — **Match whole word** | Disables prefix and stemmed matching |
| `.*` — **Use regular expression** | Evaluates the query as one regular expression across text fields |

All three are off by default. Case and whole-word constraints are enforced on
result snippets; an invalid regular expression returns no matches.

---

## Query Syntax

### Terms, prefixes, and phrases

- `apple banana` — Both words must appear (implicit `AND`).
- `arch` — Matches words starting with `arch` as you type (for example
  `architecture`). Prefix search is automatic; a trailing `*` is not an
  operator.
- Words of four or more characters also allow one typo (edit distance 1).
- `"deep work"` — Exact phrase; both words must appear together in the title
  or body. Multi-word proximity receives an additional ranking bonus.
- `architecture -meeting` — Excludes notes containing `meeting`.
- `project OR archive` — Either branch may match (`OR` is
  case-insensitive). Parentheses group expressions:
  `(project OR archive) -draft`.
- `-(tag:project tag:ideas)` — Negates a group.

Plain terms match title, body, and tag text, so `architecture` can also match a
`#architecture` tag. Title matches rank ahead of body matches, and exact words
rank ahead of prefixes. Content is stemmed and ranked with BM25.

### Tag filters

- `tag:project` — Matches `#project` and nested tags beneath it such as
  `#project/alpha`.
- `tag:mainframe/` — Trailing slash matches descendants only.
- `tag:a/b` — Respects segment boundaries, so it does not match `a/bc`.
- `tag:*/test` — Wildcard leaf match; `*` is only valid as the first segment
  of a leaf.
- A leading `#` is accepted in the operand (`tag:#mainframe/test`).
- `tag:project -tag:archive` and `tag:project OR tag:ideas` compose with
  other clauses.

Tag operands are canonicalized case-insensitively. Empty segments, bare
numeric tags, and malformed wildcards make the query invalid.

### Body scopes

Body scopes restrict terms to a single unit. All terms inside the scope must
occur in that unit; scopes are valid only on the top-level `AND` path (not
inside `OR` or a negated group).

| Query | Unit |
| :--- | :--- |
| `line:(ship fast)` | One source line |
| `block:(ship fast)` | One block (blank lines and headings split blocks; fenced code stays distinct) |
| `section:(ship fast)` | One Markdown section under a heading |
| `task:(ship fast)` | One task line outside fenced code |
| `task-todo:(ship fast)` | One task that is todo, in progress, or on hold |
| `task-done:(ship fast)` | One task that is done or cancelled |

The bare forms `task:`, `task-todo:`, and `task-done:` are also valid without
terms, matching any task in that state.

### Leaf-type filters

A leading `:` filter narrows results by leaf kind. It may stand alone (for
example `:c`) or prefix the rest of the query (`:m project status`).

| Prefix | Matches |
| :--- | :--- |
| `:m` | Markdown notes |
| `:d` | Drawings |
| `:c` | Canvases |
| `:b` | Boards (Kanban) |
| `:k` | Calendars |
| `:t` | Notes containing at least one checkbox task |

The query language does not currently provide `path:` or `file:` filters.

---

## Result Preview

The search overlay renders the selected match using the same reading-mode
editor stack as a normal note: embeds resolve, DQL blocks execute, tasks and
Mermaid diagrams render under the normal vault trust rules, and frontmatter
appears as Properties. The preview highlights matched lines and opens the note
at the selected anchor. If a preview cannot be loaded, the pane shows **Preview
unavailable.**

## Find & Replace in a Note

Find & Replace is separate from vault search and operates on the active editor:

- `Cmd/Ctrl+F` (**Find…**) opens the find panel.
- `Cmd/Ctrl+H` (**Replace…**) opens the panel with the replace row expanded.
- The panel has previous/next match buttons, a match counter, and `Aa`,
  whole-word, and `.*` regex toggles.
- Selected text pre-fills the find field (up to 100 characters).
- `Enter` in the find field moves to the next match.
- In the replace field, **Replace** replaces the current match and
  **Replace all** replaces every match; `Cmd/Ctrl+Alt+Enter` triggers Replace
  all.
- `Esc` closes the panel. Read-only reading views omit the replace row.

This is Basalt's own CodeMirror panel, not the browser's or Electron's native
find bar.

## Related

- [Task format](/docs/guides/tasks/format) — checkbox task syntax used by task scopes
- [Search source](https://github.com/PranavKumar9529desai/Basalt/blob/main/crates/basalt-search/src/tantivy/query/parse.rs) — query parser and operators

