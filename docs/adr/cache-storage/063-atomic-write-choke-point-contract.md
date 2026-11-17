# ADR-063: Atomic Write Choke-Point Contract

- **Status:** Implemented (2026-10-16)
- **Deciders:** Basalt Core
- **Consulted:** Rust backend, Watcher, Tantivy indexer, Plugins

---

## Context and Problem Statement

When notes and assets are created, updated, renamed, or deleted on disk, multiple asynchronous subsystems react:

1. The filesystem watcher (`notify` / Linux inotify / Windows ReadDirectoryChangesW / macOS FSEvents) detects disk mutations and emits change batches.
2. In-memory `Vault` note graph and metadata caches need synchronization.
3. The Tantivy full-text index and Nucleo fuzzy cache require document updates.
4. Active tabs, backlinks, and graph views need notifications.

Without a single write choke-point, direct disk writes (`std::fs::write`, `std::fs::rename`) caused **watcher echo loops**: the application's own writes surfaced as external changes, triggering redundant disk re-reads, duplicate parsing, lock contention, and race conditions.

## Decision

Every backend mutation touching note or asset files on disk MUST follow the 4-step write choke-point contract codified in `crate::core::write_choke`:

```
1. Register Self-Write Marker
   └─ st.self_writes.insert(abs_path)
2. Perform Filesystem I/O
   └─ std::fs::write / rename / remove
3. In-Memory Index Synchronization
   └─ index_upsert / index_remove on Vault & SearchState
4. Failure Rollback
   └─ if step 2 fails, remove marker from self_writes
```

### Invariants

1. **Self-Write Registration is Pre-Emptive:** The marker is placed in `AppState.self_writes` _before_ the filesystem is touched, guaranteeing that the operating system watcher event will match and be discarded on arrival.
2. **Single Shared Handle Carrying:** Commands executing inside worker threads or `spawn_blocking` MUST use `crate::core::write_choke::WriteState::from_state(&state)`. Ad-hoc mirror structs (e.g. `TaskWriteState`, `DrawingWriteState`) are prohibited.
3. **Rollback Safety:** If a disk operation errors, the marker is cleared immediately so subsequent external writes to the same path are not accidentally suppressed.
4. **Durable Atomic Flush:** `atomic_write_file` MUST execute `temp.as_file().sync_data()?` prior to `temp.persist(path)` (rename) to ensure data blocks reach non-volatile storage before the directory journal commits, preventing 0-byte file truncation on sudden crash or power loss.
5. **In-Memory Body Cache Write-Through:** `write_note` synchronizes the `moka` in-memory text cache (`session.body_cache`) on every successful commit (size-gated to notes $\le 512\text{ KB}$), guaranteeing subsequent reads resolve in $<15\ \mu\text{s}$ without disk I/O.
6. **Database Eventual Durability:** `redb` database mutations triggered by editor typing and workspace snapshotting MUST use `Durability::Eventual` to eliminate synchronous `fsync` stalls on the IPC thread.

## Amendment (ADR-107, 2026-11-16)

Step 3 emits one `VaultChange` per committed mutation through the session's
`ChangePublisher`; the publisher coalesces it into one
`vault://batch-file-changed` batch. Self-write markers and watcher suppression
are unchanged — an app write still publishes even when the watcher drops its
duplicate.
