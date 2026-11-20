# Write choke-point

- Status: accepted

Every backend mutation touching note or asset files on disk MUST follow the 4-step contract in `crate::core::write_choke`. Direct `std::fs::write` / `std::fs::rename` caused watcher echo loops — the app's own writes surfaced as external changes, triggering redundant re-reads, duplicate parsing, lock contention and races.

```text
1. Register Self-Write Marker   └─ st.self_writes.insert(abs_path)
2. Perform Filesystem I/O       └─ std::fs::write / rename / remove
3. In-Memory Index Sync         └─ index_upsert / index_remove on Vault & SearchState
4. Failure Rollback             └─ if step 2 fails, remove marker from self_writes
```

**Invariants:**
1. Self-write registration is pre-emptive: the marker is placed before the filesystem is touched, so the watcher event matches and is discarded on arrival.
2. Single shared handle carrying: commands in worker threads or `spawn_blocking` MUST use `crate::core::write_choke::WriteState::from_state(&state)`. Ad-hoc mirror structs (`TaskWriteState`, `DrawingWriteState`) are prohibited.
3. Rollback safety: if the disk operation errors, the marker is cleared immediately so later external writes to that path are not suppressed.
4. Durable atomic flush: `atomic_write_file` MUST call `temp.as_file().sync_data()?` before `temp.persist(path)`, so data blocks reach non-volatile storage before the directory journal commits — no 0-byte truncation on crash or power loss.
5. In-memory body cache write-through: `write_note` synchronizes `session.body_cache` on every successful commit (size-gated to notes ≤ 512 KB), so subsequent reads resolve in <15 µs without disk I/O.
6. Database eventual durability: `redb` mutations from editor typing and workspace snapshotting MUST use `Durability::Eventual` to keep synchronous `fsync` off the IPC thread.

Step 3 emits one `VaultChange` per committed mutation through the session's `ChangePublisher`, which coalesces it into one `vault://batch-file-changed` batch. Self-write markers and watcher suppression are unchanged — an app write still publishes even when the watcher drops its duplicate.
