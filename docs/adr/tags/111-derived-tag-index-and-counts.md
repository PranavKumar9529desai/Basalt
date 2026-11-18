# ADR-111: Tag Index Ownership — Derived Counts, No Persistence

- **Status:** Accepted 2026-11-17. Implemented: `basalt-vault::tag_index`.
- **Deciders:** Basalt Core
- **Consulted:** ADR-052 (VaultDb cache), ADR-056 (WorkspaceDb), ADR-107 (change journal and derived state), ADR-108 (tag identity), ADR-109 (query grammar)
- **Extends:** ADR-107 family set (`Tags`)

## Context and Problem Statement

The Tags pane and autocomplete answered every call by walking all note metadata: `all_tags()` flattened and sorted every tag per keystroke, and `tag_counts()` built a fresh map per pane open. At 25k notes × ~16 tags that is ~400k tag visits per call, and the pane additionally re-aggregated child counts in the renderer.

Three consumers now need the same derived facts:

1. the pane (direct and subtree counts, tree order),
2. autocomplete (prefix, most-used first),
3. rename and the planned tag browser (which notes carry an exact key).

Nothing persisted may become a second source of truth: note metadata is the authority, and ADR-107 already owns tag invalidation.

## Decision

### 1. One derived index inside `Vault`

`TagIndex` (`crates/basalt-vault/src/tag_index.rs`) is a `BTreeMap` from canonical tag key to:

```text
TagNode { direct: u64, recursive: u64, notes: Vec<NodeId> }
```

- `direct` — notes carrying exactly that key.
- `recursive` — notes carrying that key **or any child**, deduplicated per note.
- `notes` — exact-key holders only, stored as arena ids (4 bytes each), resolved to paths at the seam.

### 2. Counting is per note, not per path

A note tagged both `mainframe` and `mainframe/test` contributes **one** to `mainframe`'s recursive count. Adding a note therefore unions the key plus all ancestors before incrementing; removing does the same in reverse, so add/remove are symmetric by construction.

### 3. It is never serialized

The field is `#[serde(skip)]`. Warm boot already replays every note through `add_note_metadata` (`VaultDb::populate_vault`), so the index rebuilds from the same authority that produced the cache. A skipped field cannot drift after a restore, and no migration exists to write.

### 4. Invalidation stays in the existing family

`add_note_metadata` and `remove_note` already record `FamilyMask::TAGS`; the index updates inside that same mutation, under the same write lock. Views re-derive through the tags owner store fed by `AppEventBridge` — this ADR adds no event.

### 5. Empty branches are pruned

A release that drops a node's recursive count to zero removes the node, so a renamed or deleted child cannot leave a ghost parent in the pane or autocomplete.

## Consequences

### Positive

- Pane open and autocomplete become map/range reads: `tag_counts()` copies the nodes, `tag_suggestions(prefix, limit)` is a `BTreeMap` range scan plus a small sort.
- Rename can ask `tag_notes(key)` for exact holders instead of scanning the vault.
- Exact and subtree counts coexist, which is what the pane toggle needs.
- One more derived surface follows ADR-107's pattern instead of inventing invalidation.

### Negative

- Per-note tag lists now allocate a `TagKey` once per tag per add (boot cost, measured in the app).
- The index holds one `Vec<NodeId>` per exact tag: ~1.6 MB at 25k × 16 tags in the worst case.
- `all_tags()` returns canonical keys; written casing is display data and arrives with tag records (ADR-110).

## Validation

- `tag_index` unit tests: ancestor recursion, per-note dedupe, prune-on-last-holder, prefix ranking, canonical filtering.
- `vault` integration test: two notes across a three-level tree; direct/subtree counts, `tag_notes`, `tag_suggestions`, and pruning after removal.
- `VaultDb` round-trip test: a hydrated vault answers tag counts from the replayed metadata.

## Non-goals

- Persisting the index, a tag page surface, co-occurrence caching, or tag records.
