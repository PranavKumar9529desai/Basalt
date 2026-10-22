# ADR-056: Transactional Workspace Persistence with a Dedicated `redb` Database

**Decision (TL;DR):** Persist Basalt's live per-vault workspace through a dedicated `WorkspaceDb` backed by `redb` at `.basalt/workspace.redb`. Keep `VaultDb` separate: it remains a disposable, application-cache index of vault-derived metadata. `workspace.redb` is authoritative for workspace state; the legacy `.basalt/workspace.json` file is a migration/export format, never a second live source of truth.

**Status:** Accepted 2026-10-14 — implementation in progress.
**Date:** 2026-10-14
**Extends:** [ADR-018](../foundations/018-tab-lifecycle-and-persistence.md) (tab lifecycle and session restore), [ADR-025](../ui-layout/025-split-pane-layout-tree.md) (serializable split layout), [ADR-052](../boot-vault/052-vault-indexing-and-acid-cache.md) (redb cache precedent)
**Relates to:** [ADR-043](../ui-layout/043-obsidian-style-side-dock.md), [ADR-048](../plugins/048-plugin-workbench-integration-and-runtime.md), [ADR-049](../plugins/049-dynamic-plugin-leaf-types.md), [ADR-054](../boot-vault/054-boot-stage-readiness.md)
**Layer:** `apps/tauri/src-tauri/src/core/workspace.rs`, `AppState`, tabs persistence, and the per-vault `.basalt/` state directory

---

## 1. Context

The current workspace path is a read-modify-write JSON cycle:

```text
load .basalt/workspace.json
→ parse the entire document
→ replace one key
→ rewrite the entire document
```

`apps/tauri/src-tauri/src/core/workspace.rs::save_workspace` ignores directory and write failures and writes directly to the final path. A crash or competing writer can therefore leave a truncated snapshot or lose an update.

Basalt already uses `redb` successfully for `VaultDb` (`ADR-052`). That database is intentionally derived cache data stored outside the vault. `VaultDb::open_or_create` may delete and recreate a corrupt or incompatible database, which is correct for an index that can be rebuilt but is unsafe for user-owned workspace state.

Workspace state is different from vault indexing:

- tabs, panes, docks, and future tree state are user state;
- it belongs to one vault and should follow that vault;
- it must survive crashes and concurrent updates;
- it must not be silently deleted as cache recovery;
- its identity must use vault-relative paths, not machine-specific absolute paths.

Named workspaces, multi-vault registry state, and pop-out windows are separate product decisions. This ADR establishes the storage seam without committing to those features.

## 2. Decision

### 2.1 Separate database and ownership

Create a dedicated `WorkspaceDb` module. It MUST NOT share the existing `VaultDb` file or corruption policy.

```text
.basalt/workspace.redb       authoritative workspace state
app cache/<vault-hash>.redb  derived VaultDb index/cache
```

`WorkspaceDb` owns only workspace state. `VaultDb` continues to own note metadata, mtimes, graph edges, and tag indexes.

**Amended 2026-10-22 (ADR-083).** `WorkspaceDb` also owns the **`vault_settings`
table** — the per-vault settings tier that ADR-030 §6 defined but never
implemented (it named a `.basalt/settings.json` sidecar, written before this ADR
chose redb for per-vault state). That table is keyed by setting name and written
one key per transaction. Settings are deliberately **not** a field of
`WorkspaceSnapshot`: `save_workspace_snapshot` takes the whole struct from the
frontend with `#[serde(default)]` fields, so a snapshot built without them would
default them away and overwrite the live record. Formally:

```text
.basalt/workspace.redb
  meta · live_workspace · recovery · named_workspaces · vault_settings
```

The schema version therefore moves 1 → 2; `initialize_schema` must accept v1,
create `vault_settings`, and write v2 rather than rejecting existing vaults.

### 2.2 Initial schema

The first schema stays deliberately small:

- `meta`: schema version and current vault identity;
- `live_workspace`: one typed record under `current` containing the versioned live snapshot;
- `recovery`: last-known-good live snapshot metadata or backup record.
- `vault_settings` (added with ADR-083, schema v2): per-key vault-scoped settings.

The live record is a typed `WorkspaceSnapshot` encoded with the existing binary serialization convention. It includes the layout tree, tabs, active pane, docks, and vault-tree UI state once that state is migrated into the snapshot.

The schema MUST leave named workspaces out until their product semantics are accepted. A later schema MAY add `named_workspaces` without changing the live record contract.

### 2.3 Typed command interface

Replace generic key mutation as the long-term seam:

```text
get_workspace_snapshot() -> WorkspaceSnapshot
save_workspace_snapshot(snapshot: WorkspaceSnapshot) -> Result<()>
```

The frontend owns one debounced snapshot flush; the backend commits the full snapshot and recovery copy in one redb write transaction. The old generic key command is removed from the Tauri interface.

### 2.4 Migration and recovery

On first open:

1. open and validate `workspace.redb`;
2. if absent, read and validate legacy `.basalt/workspace.json`;
3. write the migrated snapshot transactionally;
4. retain the legacy file as an export/recovery artifact until an explicit cleanup policy exists.

If the primary database is corrupt or has an unsupported schema:

1. attempt the last-known-good recovery record;
2. attempt legacy JSON migration if present;
3. load registry defaults and surface a recoverable error state.

`WorkspaceDb` MUST NOT silently delete user workspace state merely because its schema or bytes are invalid.

### 2.5 Path identity

Persisted workspace paths MUST be canonical vault-relative `VaultPath` values using forward slashes. Absolute filesystem paths are resolved only at the Rust filesystem seam.

This applies to tab paths, leaf state, tree expansion state, workspace snapshots, and plugin workspace references. Migration normalizes legacy absolute paths when they are inside the active vault root.

### 2.6 Durability and performance

`redb` transactions provide the atomicity boundary for workspace updates. The implementation retains an open per-vault database handle in `AppState` rather than reopening the file for each save.

The primary performance goal is correctness and removal of full-document read-modify-write races. Read latency improvements MUST be measured rather than assumed; a small workspace may not show a user-visible difference over one JSON read and parse.

### 2.7 No dual live sources

After migration, `workspace.redb` is authoritative. The implementation MUST NOT write both JSON and redb on every update. JSON remains an explicit migration/export format only; maintaining two live copies would create divergence and conflict semantics that no caller can reason about.

### 2.8 Prohibition on Webview `localStorage`

Basalt is a desktop application with native transactional storage engines (`WorkspaceDb` and `VaultDb`). Webview `localStorage` is prohibited for persisting workspace state, user preferences, pinned commands, or layout settings.

`localStorage` in CEF/Chromium runtimes is subject to origin isolation boundaries, partition flushes, and cache evictions; it does not travel with the vault folder and does not participate in ACID transactions. All vault-scoped customization (such as pinned commands, tab layouts, and dock configurations) MUST persist natively into `workspace.redb` via `save_workspace_snapshot` / `WorkspaceDb`.

## 3. Consequences

### Positive

- Workspace commits are atomic and survive process interruption without torn JSON writes.
- The backend no longer reads and rewrites the entire workspace map for one update.
- Concurrent workspace writers serialize through the database transaction.
- Workspace state has a dedicated corruption and migration policy instead of inheriting cache deletion behavior.
- VaultDb remains disposable and rebuildable without risking user layout state.
- The storage seam can later support named workspaces without redesigning live restore.

### Negative

- `.basalt/workspace.redb` is binary and less friendly to Git diffs than JSON.
- Schema migrations become an owned responsibility.
- A database backup/recovery path is required; redb does not remove the need for recovery UX.
- Plugins and frontend callers must migrate from generic workspace keys to the typed snapshot contract.

### Deliberately deferred

- Named workspace behavior and naming conflicts.
- Multi-vault registry and pop-out window ownership.
- JSON synchronization as an active dual-write format.
- Splitting the live snapshot into many tables; the first implementation uses one typed current snapshot to keep the interface small.

## 4. Landing sequence

1. Implement `WorkspaceDb`, schema validation, migration, and recovery tests.
2. Add the per-vault handle to `AppState` and replace route-loader restore/save commands.
3. Migrate persisted references to `VaultPath`.
4. Add tree expansion and unknown-leaf preservation to the typed snapshot.
5. Unify watcher/plugin/specialized writes with VaultDb updates.
6. Add complete visible-file tree semantics and structural events.
7. Add deleted-Markdown-file recovery (not periodic content snapshots), generalized workspace operations, metadata-cache parity, named workspaces, and multi-vault lifecycle as subsequent slices.

## 5. Validation

The seam tests MUST prove:

- a committed snapshot is restored after reopening the database;
- an interrupted/uncommitted transaction does not expose a partial snapshot;
- legacy JSON migrates once and preserves layout;
- unsupported/corrupt primary state recovers without silent deletion;
- absolute legacy paths inside the vault normalize to `VaultPath`;
- concurrent saves produce one complete valid snapshot, never truncated JSON or mixed keys;
- `VaultDb` corruption/recreation cannot affect `WorkspaceDb`.
