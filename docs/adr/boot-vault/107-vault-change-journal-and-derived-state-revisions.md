# ADR-107: Vault Change Journal and Derived-State Revisions

- **Status:** Accepted (2026-11-16). Implementation staged; see “Status” below.
- **Deciders:** Basalt Core
- **Consulted:** ADR-015 (frontmatter engine), ADR-063 (write choke), ADR-065 (session primitives), ADR-078 (event bridge), ADR-079 (metadata layout), ADR-080 (frontmatter storage), ADR-088 (workspace store), ADR-090 (lifecycle primitives)
- **Supersedes:** the implicit assumption that a pane may snapshot a vault-derived read once and keep it

---

## Context and Problem Statement

Two observed failures, one cause:

1. A tag written through the properties panel never reached the tag pane. The
   panel wrote `tags:["mainframe","mainframe/vsam"]` (no space after the colon),
   which `serde_yaml_ng` rejects, so `consume_frontmatter` discarded every tag,
   link, and alias in the block. The panel still rendered chips because it used
   a different, line-oriented parser.
2. A tag written in the note body reached `Vault` and Tantivy but the tag pane
   still showed the old list until the app restarted. The pane fetches
   `get_tag_counts` once on mount and nothing invalidates it.

Both are instances of one missing plane: **vault-derived read state has no
owner, no revision, and no invalidation signal.** Every derived surface
(tree, tags, backlinks, graph, assets, note metadata) independently remembers
when to re-fetch, and there are 21 `invoke` read sites in `features/` with no
shared contract.

Obsidian answers this with one cache and one event family: `MetadataCache`
watches every vault change (including its own writes), recomputes per file,
emits `changed`/`finished`, and panes always pull fresh from the cache
(`TagPane` subscribes to `finished` and calls `getTags()`). VS Code answers it
with typed event ownership: `IFileService.onDidRunOperation` for app operations,
`onDidFilesChange` for external ones, derived services batched behind
`RunOnceScheduler`, and views refresh on visibility to compensate for dropped
events. Both are “the data owner emits, consumers re-derive”; neither lets a
pane own a stale private snapshot.

Basalt already owns every other plane: ADR-088 (workspace state), ADR-090 +
ADR-073 (working copies), ADR-066 (document sync), ADR-063 (vault mutation),
ADR-070/078 (external change batches), ADR-065 (generation identity), and the
lifecycle primitives in `@workspace/utils`. The missing piece is the read-side
mirror of ADR-063.

## Decision

### 1. One closed data-family set

```rust
pub enum DataFamily { Tree, Tags, Links, Assets }
```

Every vault-derived read belongs to exactly one family. A new surface picks a
family instead of inventing an invalidation rule. `Search` and `Diagnostics`
have no consumer today and are intentionally excluded.

### 2. Rust: `Vault` journals mutations, the session drains once

- `Vault` gains a `ChangeJournal` (`Option<Vec<FamilyMask>>`, `None` by
  default so tests, benches, and `basalt-tables` pay nothing). It is enabled
  only after boot publish.
- `add_note` / `remove_note` / `upsert_asset` / `touch` record the families
  their delta affects. Content-only edits also set `Notes|Search` because a
  prose edit changes no `FileMetadata` field.
- Drain happens in a **batch guard** wrapped around the dispatcher (and the
  watcher batch, `reindex_vault`, plugin threads, quit flush), not once per
  watcher batch — an app save can complete in a quiet vault with no watcher
  event at all.
- The guard emits exactly one event per drained batch:

```
vault://data-changed {
  generation: u64,      // ADR-065 session identity
  revision: u64,        // absolute, monotonic, assigned under the emit lock
  families: u32,        // FamilyMask bits
  paths: string[]       // capped; app note writes only
}
```

`vault://batch-file-changed` keeps its current meaning: external changes only,
consumed by the editor and graph reconciliation. ADR-063's self-write
suppression is unchanged; `data-changed` is a separate app-level signal.

`origin` is deliberately absent. Self-write markers are inserted by the command
and consumed by the watcher thread, so “app vs external” is not computable at
the emit site; false origins would suppress real external edits.

### 3. Renderer: revisions, not snapshots

- `RevisionStore<K>` (`packages/utils/src/revision.ts`) is the single source of
  “this datum changed”: per-key monotonic counters, one coalesced notification
  per microtask, stable snapshot reference.
- `ConvergingQueries` (`packages/utils/src/converging.ts`) closes the
  bump-during-await hole that `SingleFlight` cannot see: capture the revision,
  load, compare, reload once (bounded by `maxRounds`), cancel cleanly.
- `get_vault_revision` is the pull path for dropped events: on window focus
  (`app://instance-focus`) and on `visibilitychange` the renderer compares the
  host revision with the last applied batch and re-derives every family when
  the host is ahead (`vaultRevisionHub.sync`). Events remain a hint, not the
  source of truth.
- `useVaultQuery(family, key, load)` (`packages/views`) is the only hook a view
  uses for vault-derived JSON data. Two binary data-plane loaders are
  sanctioned as family owners instead: `refreshVaultTree` (`get_vault_tree`)
  and the graph loader (`get_graph`). Both read through `coreBulk`, keep the
  existing store/engine hydration, and subscribe to their family revision
  (`tree` debounced 200 ms; `links`/`tags` through the loader scheduler).
  Their payload is an `Arc<[u8]>` decoded into a store, which the
  state-per-load hook cannot own without a second cache. It reads the family revision, subscribes to
  `onVaultDataChanged`, refetches on `vault:stage` / focus / visibilitychange,
  and consumes the convergence loop. No second cache, no feature store change
  (ADR-088 stands).
- `shared/vault-state/` is the only place mapping `vault://data-changed` to
  families/revisions and resetting on `vault:stage`. Features reach it through
  `ViewServices` and never import it directly.

### 4. Frontmatter: one validity decision, one write grammar

Amends ADR-015 rules 1 and 4:

- The panel and the indexer share the same acceptance predicate. The panel's
  parse (`parse_frontmatter`) first runs the same `serde_yaml_ng` parse the
  indexer uses; a block that fails is reported as `InvalidYaml` with no
  entries, and the editor renders the raw block (`frontmatter.wasm` returns no
  model). Structured chip editing is offered only for blocks the indexer can
  read.
- A property edit replaces the **whole entry range** (key line through the last
  continuation line) with `key: value`, replacing only the value bytes when the
  key exists. `tags:` (empty template) therefore becomes `tags: ["a"]`, never
  `tags:["a"]`. Renames are the same single change.
- The block is never re-serialized as a whole (ADR-015 rule 4 still holds).

### 5. Scale prerequisites (shipped with step 3)

The journal makes refetching faithful; without these it would make the app slower:

1. `prune_orphan_tags()` runs once per batch, not per `add_note` (currently
   0.9–1.26 ms/note, ≈22–31 s for a 25k checkout).
2. `structure_revision` (path set) is split from `graph_revision`
   (tags/links/embeds); content-only saves no longer invalidate the 136 ms tree
   projection and 150 ms graph snapshot.
3. `rebuild_asset_relationships()` is gated on a link/embed diff instead of
   running per watcher batch.

## Status

| Step | Scope | State |
|---|---|---|
| 1 | ADR-107, `RevisionStore`, `ConvergingQueries` (+ tests), frontmatter validity alignment, docs/vocabulary | shipped |
| 2a | `DataFamily`, session revision, `vault://data-changed` wire | shipped |
| 2b | `Vault`-owned `ChangeJournal` (family diff per mutation) + `ChangeGuard` drained at the dispatcher and watcher batch | shipped |
| 3 | Scale prerequisites: batch tag prune (`begin/end_note_batch`), split `note_revision`/`link_revision`, gated asset rebuild | shipped |
| 4a | `RevisionStore` + hub in `shared/vault-state/`, bridge topic, tag pane consumer | shipped |
| 4b | `useVaultQuery` in `packages/views`; tags, backlinks, tree, and graph consumers; `basalt/no-direct-vault-reads` lint rule | shipped |

## Invariants

1. A derived view never renders data older than the revision it read; a bump
   during a load produces one trailing reload (`ConvergingQueries`).
2. Revision numbers are absolute and monotonic per session, assigned where the
   event is emitted, never before.
3. Events are droppable; convergence is guaranteed by the pull path
   (`get_vault_revision`, refetch on focus/visibility) plus the generation
   reset, not by delivery.
4. Boot/bulk indexing does not emit `data-changed` (indexing owns its own
   progress events).
5. `basalt-vault` stays host-free: the journal records deltas; the session
   emits.
6. A module does not call the derived JSON read endpoints (`get_tag_counts`,
   `get_backlinks`, `get_graph`, `get_vault_tree`) unless it imports and calls
   `useVaultQuery`; the two binary loaders above own their family instead
   (`basalt/no-direct-vault-reads`).

## Non-goals

- A generic query cache, a second event bus, or retries/backoff.
- Re-enabling watcher events for self-writes.
- Whole-block frontmatter re-serialization.

## Consequences

- Tag, tree, backlink, and graph panes converge on any app or external write
  without a restart.
- Invalid frontmatter degrades to editable raw YAML instead of silently
  vanishing from every index.
- One plane to extend for future derived surfaces; the family list is the only
  place a new surface registers its invalidation.
