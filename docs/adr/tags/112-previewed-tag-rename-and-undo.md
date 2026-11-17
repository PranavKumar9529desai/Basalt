# ADR-112: Previewed Tag Rename and Undo

- **Status:** Accepted 2026-11-17. Implemented: plan + apply + in-memory undo; aliases and saved queries are not part of this slice.
- **Deciders:** Basalt Core
- **Consulted:** ADR-063 (write choke point), ADR-108 (tag identity), ADR-111 (derived tag index)
- **Extends:** ADR-063's self-write contract

## Context and Problem Statement

Renaming a tag rewrites note text and frontmatter across the vault. Two
problems follow:

1. The user confirms a rename without knowing its blast radius — how many
   notes, how many child tags, which files.
2. There is no way back. A wrong rename (or delete) is a text migration across
   every affected file, and Obsidian's answer is the Tag Wrangler plugin with no
   core undo.

The derived tag index now knows exactly which notes carry a key and its
descendants (ADR-111), so the count is a lookup instead of a scan.

## Decision

### 1. Preview first, then apply

`plan_tag_rename(old, new)` answers `{ oldTag, newTag, notes, subtags, files }`
from the tag index: exact holders plus every descendant, deduplicated, capped at
50 sample paths. It writes nothing. The pane shows a confirmation dialog with
`N notes`, `M subtags`; only then does `tag_rename` run.

The plan is a count for confirmation, not a byte-level promise: apply still
rescans disk, because the index can lag a file that changed a moment ago.

### 2. Undo is one bounded in-memory snapshot

Before the first write, `tag_rename_impl` already holds each note's previous
bytes. After all writes and index upserts succeed, the originals are stored in
`AppState.tag_undo` (vault root + `(path, previous bytes)`), capped at 64 MB.
Over the cap the slot is cleared: the operation succeeds without offering a
partial restore.

`undo_tag_rename` writes those bytes back through the same choke point
(self-write markers first, rollback on failure, vault + search upsert), then
consumes the snapshot. A snapshot from another vault is refused, never applied
to the wrong root. A second undo reports "nothing to undo".

The snapshot is per `AppState`, so tests and parallel vault sessions cannot see
each other's undo. It is deliberately not persisted: an undo across a restart is
a different design (journal replay), not a free extension.

### 3. Delete shares the machinery

`tag_delete` is `tag_rename` with an empty replacement, so it gets the same
snapshot and undo. Emptying a frontmatter list writes `tags: []` — a bare
`tags:` key is invalid for the indexer (ADR-107).

## Consequences

### Positive

- A destructive text migration has a preview and a one-step undo without a
  plugin.
- Undo goes through the canonical write path, so the watcher stays quiet and the
  index matches disk.
- The pane's rename dialog states the blast radius; blur cancels instead of
  silently committing.

### Negative

- Memory: up to 64 MB of prior note bytes for one operation.
- Undo covers the last operation only, and only for the current process.
- Aliases (multiple spellings for one canonical tag) and saved tag queries are
  not implemented; nothing in this slice pretends otherwise.

## Validation

- Rust: plan counts exact holders + subtags and never writes; undo restores
  previous bytes once, then reports nothing to undo.
- UI: rename flow asserts `plan_tag_rename` runs before `tag_rename`; toolbar
  undo dispatches `undo_tag_rename`.
- Live: delete on a throwaway vault rewrites the note, leaves `tags: []`, and
  removes the key from the index (`tag-pin-delete-shot.ts`).

## Non-goals

- Alias/synonym resolution, saved queries, tag pages, undo across restart.
