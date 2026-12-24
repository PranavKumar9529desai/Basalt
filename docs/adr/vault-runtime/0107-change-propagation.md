# Change propagation

> **Amended by [ADR-0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> batches and all Rust-origin events reach the renderer as framed v5 event
> messages on the direct port, fenced by `(coreInstanceId, vaultEpoch)`;
> `ChangePublisher` coalescing and revision invariants stand.

- Status: accepted
- Absorbs: ADR-070

Watcher bursts are collected and classified, parsed once in parallel with Rayon, then flushed in a single ACID transaction. The webview receives one `vault://batch-file-changed` event with `{ changes, needsTreeRefresh }`, driving one consolidated tree update.

Vault changes enter through one `ChangePublisher` that coalesces for 16 ms, assigns an absolute revision and emits `vault://batch-file-changed`; owner stores derive their own state from those batches with store epochs. This replaces one-shot pane snapshots and the removed revision cache.

**Invariants:**
- Exactly one `fsync()` per watcher flush: all upserts in one `batch_upsert_notes`, all removals in one `delete_notes`.
- `prepare_note_batch` parses frontmatter, tags and links for the whole batch across Rayon workers.
- Exactly one batch ingress — a raw `vault://batch-file-changed` listener outside the bridge is an error.
- No store applies a batch from another generation or a read started before `reset()`.
- Revisions are absolute and monotonic per session, assigned where the batch is emitted.
- Events are hints; convergence comes from the generation reset plus the focus pull.
- `basalt-vault` stays host-free (the session owns transport); no mirror store for `activeNote`, `activeNoteBacklinks`, `vaultPath` or `sortOrder`.
- Enforced in lint by `basalt/no-direct-vault-reads`, `basalt/no-app-context`,
  `basalt/no-raw-vault-listeners`, and `basalt/no-mirror-store-fields`.

**Non-goals:** no generic query cache, no second event bus, no retries/backoff, no watcher events for self-writes, no whole-block frontmatter re-serialization.
