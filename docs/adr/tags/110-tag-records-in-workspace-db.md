# ADR-110: Tag Records in `WorkspaceDb`

- **Status:** Accepted 2026-11-17. Implemented: schema v4, commands, pane colors, editor pill hook.
- **Deciders:** Basalt Core
- **Consulted:** ADR-056 (workspace database; no sidecar), ADR-083 (vault settings tier), ADR-108 (tag identity), ADR-111 (derived tag index)
- **Extends:** ADR-056 §2.7

## Context and Problem Statement

Per-tag data has no home. Colors are CSS snippets keyed on the literal tag
name (Obsidian's only route), display casing freezes at first creation, and
there is nowhere to record what a tag means. The community answer is a plugin
or a hand-maintained note.

The repository already decided where per-vault user state lives: `WorkspaceDb`
(`.basalt/workspace.redb`), one key per transaction, no JSON sidecar, no
dual-write (ADR-056 §2.7). Tag data is user-owned, must survive cache wipes,
and has one row per tag — the exact shape that decision was written for.

## Decision

### 1. One table, one row per canonical key

```text
tag_records  (&str → JSON)
  key          canonical TagKey (ADR-108)
  color?       `#rgb…` or `var(--sat-*)`
  display?     display casing override
  description? what the tag means
  pinned       sorts before unpinned siblings
```

The table joins `vault_settings` in schema v4. `initialize_schema` accepts v3,
creates the table, and writes v4 — older vaults upgrade in place, nothing is
recreated.

### 2. Patches, not whole records

`set_tag_record` takes a field patch: a missing field is unchanged, JSON `null`
clears an optional field. The command canonicalizes `key` first, so a record
cannot point at a spelling the index does not use. Writes use
`Durability::Immediate`; a color change is one transaction and never rewrites a
map.

### 3. Colors are rendered by one stylesheet

The renderer loads records into the tags owner store
(`useVaultTagsStore`) and `TagColorStyles` emits `[data-tag-key="…"] { --sat-tag-color: … }` rules.
Surfaces opt in by emitting the attribute and reading the existing tag CSS
variables:

- editor live-preview pills — `handleTagsInLine` adds `data-tag-key`;
- the Tags pane row label uses the record color directly.

The color value is validated as a hex literal or a `--sat-*` token reference
before it reaches the stylesheet: it is the one user-controlled string that
enters CSS.

### 4. Records are not derived state

No revision family, no `useVaultQuery`: records do not change when notes
change, and a vault write must not invalidate them. The store is the single
reader; mutations refresh only the affected key from the returned record.

## Consequences

### Positive

- Color, display casing, description, and pin survive restarts and travel with
  the vault folder, transactionally, with no second source of truth.
- One stylesheet colors every surface that emits `data-tag-key`; a new surface
  needs an attribute, not a color API.
- The pane gains pin ordering and a palette without touching note files.

### Negative

- The properties pill and the graph do not emit `data-tag-key` yet: property
  tags and graph nodes still use the default accent. They are follow-ups, not
  hidden behavior.
- Display casing is stored but no surface reads it yet; the pane still renders
  canonical keys.
- A malformed record row is skipped on load with a warning, matching the
  settings tier; it is not repaired.

## Validation

- Unit: patch merge, null-clear, untouched-field survival, reload from disk.
- Live: `scripts/agent/scenarios/tag-color-shot.ts` opens the pane, sets Blue
  through the row menu, asserts the injected rule, captures, then clears it and
  asserts the rule is gone.

## Non-goals

- Tag pages, per-tag icons, alias relations (not implemented).
