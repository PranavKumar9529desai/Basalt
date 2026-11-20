# ADR-107: Vault Change Batches and Store-Owned Derived State

- **Status:** Accepted (2026-11-16, revised 2026-11-17).
- **Deciders:** Basalt Core
- **Consulted:** ADR-015 (frontmatter engine), ADR-063 (write choke), ADR-065 (session primitives), ADR-078 (event bridge), ADR-079 (metadata layout), ADR-080 (frontmatter storage), ADR-088 (workspace store), ADR-090 (lifecycle primitives)
- **Supersedes:** one-shot pane snapshots of vault-derived data, the `ChangeJournal` dispatcher guard, and the per-family `RevisionStore`/`useVaultQuery` cache

---

## Context and Problem Statement

Two failures exposed one missing plane:

1. A property-panel edit wrote valid frontmatter, but the tag pane never saw
   the new tag until a remount. The pane fetched `get_tag_counts` once.
2. An external write reached Tantivy and `Vault`, but derived surfaces had no
   single notification path and independently guessed when to re-read.

The first attempted fix (a journal drained by a dispatcher guard, plus
renderer-side revision stores and `useVaultQuery`) made invalidation a second
cache. This revision keeps the useful parts — one ingress, one batch, one
result type — and removes the parallel revision/cache layer.

## Decision

### 1. One ingress: `ChangePublisher`

`crates/basalt-napi/src/core/change.rs` owns one worker and one wire type:

- Producers submit `App(VaultChange)` (the `Vault` sink installed by the
  session) or `External(Vec<VaultChange>)` (the watcher).
- One worker coalesces for 16 ms with a maximum-latency deadline, applies
  `MAX_CHANGES` truncation, assigns the next absolute revision, and emits one
  topic: `vault://batch-file-changed`.
- Every emitted batch drops its token when the session is no longer current.
  A late flush can never mutate the next vault's stores.
- App recording is suspended with an RAII guard (`suspend_app`) during watcher
  replay and bulk indexing. A panic cannot leave the session muted.

```rust
VaultChangeBatch {
  generation, revision, origin,           // generation is the stage authority
  needs_tree_refresh, needs_link_refresh, needs_assets_refresh,
  changes: Vec<VaultChange>, truncated,
}
```

`VaultChange` carries `path`, `kind` (`created|modified|deleted|metadata`),
`mtime`, per-change `tags_changed|links_changed|assets_changed`, and
`structural`. Per-change flags are computed before mutation, so one note's
link edit does not mark every note in the batch.

`vault://batch-file-changed` replaces the old `vault://data-changed` external
topic. Self-write suppression still owns the app/external split; app writes
are published from the sink even when the watcher drops its duplicate.

### 2. One renderer ingress: `AppEventBridge`

`AppEventBridge` is the only module that listens to the batch topic. It:

- rejects a batch whose generation is not the generation set by
  `vault::stage` (generation is monotonic and stage-owned);
- fans the batch into the four owner stores before emitting any UI topic;
- derives the editor-facing external files-changed topic from the same batch,
  hiding `app`-origin batches from editor reconciliation;
- pulls `get_vault_revision` on window focus and visibility change to recover
  dropped events.

`resetVaultStores` resets tags, backlinks, tree, assets, and indexing exactly
once per stage. No view owns a private vault snapshot.

### 3. Owner stores, not a query cache

Each derived family has one store and one scheduler:

| Family | Owner                          | Coalesced read                   |
| ------ | ------------------------------ | -------------------------------- |
| tree   | `features/vault/store`         | `refreshTree` (`get_vault_tree`) |
| tags   | `features/tags/vaultTagsStore` | `get_tag_counts`                 |
| links  | `features/backlinks/store`     | `get_backlinks`                  |
| assets | `features/assets/store`        | `get_assets` + `get_asset_audit` |

Stores expose `apply(batch)`, `ensure(key)`, `reset()`, and a load/refresh
function. A store captures a per-store epoch before an await and discards a
result if `reset()` ran meanwhile. A bump while loading schedules one trailing
reload; there is no second cache and no `useVaultQuery`.

### 4. View services are a module singleton

The shell installs `ViewServices` once (`installViewServices`) before views
render; `useViewServices` reads the installed object. There is no React
provider and no application-data context. Active note and dirty state are
selectors over the tabs store, not mirror fields.

### 5. Frontmatter: one validity decision, one write grammar

Amends ADR-015 rules 1 and 4:

- Panel and indexer share `parse_frontmatter`: an invalid YAML block yields no
  structured model and renders as raw text.
- A property edit replaces the whole entry range with `key: value`; `tags:`
  becomes `tags: ["a"]`, never `tags:["a"]`.
- The block is never re-serialized as a whole.

### 6. Scale prerequisites

1. `prune_orphan_tags()` runs once per batch, not per note.
2. Link/graph revision is one counter; content-only saves do not invalidate
   the tree projection.
3. Asset relationship rebuild is gated on a link/embed diff.

## Invariants

1. There is exactly one vault batch ingress; a raw `vault://batch-file-changed`
   listener outside the bridge is an error.
2. A store never applies a batch from another generation and never applies a
   read that started before `reset()`.
3. Revision numbers are absolute and monotonic per session, assigned where the
   batch is emitted.
4. Events are hints; the generation reset plus the focus pull are the
   convergence guarantee.
5. `basalt-vault` stays host-free: `Vault` emits changes through a sink; the
   session owns transport.
6. No mirror store for `activeNote`, `activeNoteBacklinks`, `vaultPath`, or
   `sortOrder`; their owners are tabs/settings.
7. Machine checks: `scripts/checks/check-dataflow.mjs` (manifest ownership, one
   ingress, no application context, mirror fields) and
   `basalt/no-direct-vault-reads` (direct derived reads) gate `bun run lint`.

## Measurements (25k fixture, debug bench build)

| Probe | Result |
|---|---|
| `get_tag_counts` p50 | 150.3 ms |
| `get_backlinks` p50 | 63.8 ms |
| 500 external paths → tags pane read | 633.7 ms end-to-end |

Run `bun scripts/bench/dataflow.ts --port <cdp> --note <path> --vault <vault> --batch 500`.

## Non-goals

- A generic query cache, a second event bus, or retries/backoff.
- Watcher events for self-writes.
- Whole-block frontmatter re-serialization.

## Consequences

- Property-panel and external tag/link edits reach mounted panes without a
  remount; a vault switch cannot replay the old vault's batch.
- One wire type and one fan-out point to extend for future derived surfaces.
- Tests target the store contracts and the bridge's generation/flag handling,
  not a revision cache that no longer exists.
