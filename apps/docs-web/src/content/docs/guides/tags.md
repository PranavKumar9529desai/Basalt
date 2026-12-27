---
title: "Tags"
description: "Tags organize notes across folders. Basalt indexes Markdown body tags and YAML frontmatter into a vault-wide tag index."
section: guides
archetype: guide
order: 4
group: "Writing & Notes"
---
Basalt indexes tags from Markdown body text and YAML frontmatter into one vault-wide tag index, then exposes them in the **Tags** dock, in `tag:` search queries, in Bases and DQL, and in the editor.

---

## Writing Tags

Inline tags are written as `#tag` in note text (including task lines):

```markdown
#project/alpha is due next week.
```

Frontmatter tags live in a `tags` list:

```yaml
---
tags:
  - project/alpha
  - research
---
```

A leading `#` inside a frontmatter tag value is stripped, so both forms refer
to the same tag.

### Tag syntax

- Tag names use letters, digits, `_`, `-`, and `/` for nesting. Non-ASCII
  characters are allowed, so Unicode and emoji tags work.
- Inline tags must be preceded by whitespace. Headings such as `# Heading`
  therefore do not create a tag.
- Nested tags use `/`: `#project/alpha` sits under `project`. Segment
  boundaries matter: `project` does not match `projects`.
- Fenced code blocks are skipped by the metadata scanner.
- Bare numbers and hex-color-like tokens are not tags: all-digit names and
  3-, 4-, 6-, or 8-character hexadecimal tokens such as `#1984`, `#fff`, or
  `#cafe` are ignored. Avoid those shapes when naming tags.
- Tag identity is NFC-normalized and lowercase, so `#Project` and `#project`
  are the same tag. The spelling in the note stays as display text.
- A note's body tags and frontmatter tags merge into one set.
- Clicking a `#tag` pill in the editor opens search prefilled with
  `tag:<tag>`.

Tags can be searched directly with `tag:` and nested/leaf wildcard forms; see
[Search](/docs/guides/search#tag-filters).

## Tags Dock

Open the **Tags** view from the right-dock ribbon or with `dock:open-tags`.
The panel renders tags as a collapsible tree with recursive note counts.

- **Sort** by count (high to low by default, or low to high) or name
  (A–Z or Z–A).
- **Nested tags** toggles between the tree and a flat nested-name list.
  Nested display is on by default.
- **Collapse all / Expand all** folds or expands the tree; individual rows
  toggle with their chevron.
- **Filter tags** opens an input that narrows the visible rows. When nothing
  matches it reports `No tags match “…”.` with a clear action.
- Keyboard navigation follows tree semantics: arrow keys expand, collapse,
  and move through rows; `Enter`/`Space` activates a row; `Cmd/Ctrl+Enter`
  browses a parent scope including descendants.
- Loading shows a skeleton; an empty vault shows **No tags yet**; load failures
  report **Could not load tags.**

### Browsing a tag

Clicking a leaf tag (or the row's browse action) opens a note list for that
tag. Clicking a parent toggles its subtree; browsing a parent includes its
descendants. The browse header shows a breadcrumb of tag segments — click an
ancestor segment to switch scope, or use the back button. Rows open notes on
click or `Enter`/`Space`; an empty scope shows **No notes here.**

### Pinned shelf and colors

Right-click a tag row for its context menu:

- **Rename Tag** and **Delete Tag**
- **Browse notes** and **Search notes** (opens vault search with
  `tag:<full>`)
- **Tag Color** — Blue, Green, Orange, Purple, Red, Yellow, or **Clear color**
- **Pin Tag** / **Unpin Tag**

Pinned tags are lifted into a foldable **Pinned** shelf at the top of the
panel, shown with their full path. Their count includes descendants; pinned
records persist per vault. Tag colors tint the hash icon and label and survive
reloads.

### Untagged and singleton hygiene

The footer reports the total number of tags. When the vault has untagged notes
— notes whose tags are absent or rejected by tag identity rules — an
**Untagged** button opens a note list for them. When a **Used once** count is
present, toggling it filters the tree to tags with a direct note count of
exactly one. Filtering hides the Pinned shelf while active.

---

## Rename, Merge, Delete, and Undo

Tag mutations rewrite every affected note as one write-lane batch so inline
hashtags and frontmatter `tags` lists stay consistent.

- **Rename:** start **Rename Tag** from the context menu (or the `tags:rename`
  command, which opens the Tags dock). Type the new name and commit. If the
  target tag already exists (ignoring case), an alert dialog titled **Merge
  tags** explains that notes carrying both tags will be merged; confirming
  **Merge** runs the rewrite. Otherwise a **Rename tag** preview shows how
  many notes (and subtags) will be rewritten; confirming **Rename** applies
  it.
- **Merge:** renaming onto an existing tag merges them. Body hashtags and
  nested children are rewritten; frontmatter `tags:` lists keep their other
  entries and only the matching entry changes. Notes that did not change are
  not written.
- **Delete:** **Delete Tag** (`tags:delete`) asks for confirmation that the
  tag will be removed from all notes across the vault, then strips it from
  body text and frontmatter lists. Frontmatter remains valid (`tags: []` when
  emptied).
- **Undo:** after a rename, merge, or delete, the toolbar's **Undo last tag
  operation** restores the previous note contents for that last operation.
  The undo snapshot is kept in memory and covers one operation; if the vault
  changed since the operation, Basalt refuses to restore it with an error
  notice.

Line endings and trailing newlines are preserved during rewrites. Only notes
that actually contain the tag are written.

## Related

- [Search](/docs/guides/search#tag-filters) — `tag:` query syntax, subtrees, and wildcard leaves
- [Bases](/docs/guides/bases) — edit tags and other properties in table cells
- [Editor](/docs/guides/editor) — Markdown tag entry and reading view
- [Properties](/docs/guides/properties) — `file.tags` and frontmatter tag editing

