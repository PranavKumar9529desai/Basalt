# ADR-072: GraphSnapshotCache & Asynchronous Binary Delivery

- **Status:** Accepted; implemented (2026-10-17)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Graph Engine, WebGL2 Simulation, CEF Runtime

---

## Context and Problem Statement

Basalt provides an interactive 2D graph view backed by a WebGL2 renderer and a WASM force-directed simulation (`crates/basalt-graph`). The graph snapshot is requested over Tauri IPC via `commands/vault/mod.rs:141-156`:
```rust
#[tauri::command]
pub fn get_graph(state: State<AppState>) -> AppResult<tauri::ipc::Response> {
    let vault_path = state.vault_path.read()?...;
    let vault = state.vault.read()?...;
    let snapshot = basalt_vault::build_graph_snapshot(&vault, Path::new(&vault_path))?;
    let bytes = basalt_vault::encode_graph_snapshot_binary(&snapshot)?;
    Ok(tauri::ipc::Response::new(bytes))
}
```

### Observed Before Implementation

At the time this ADR was drafted, `get_graph` built and encoded a snapshot synchronously on every call. `build_graph_snapshot` also built a flat tree, whose construction checked note paths and traversed directories. These costs scaled with vault size; this ADR records no measured syscall count or latency.

There was no graph-binary cache in the command path, so returning to the graph repeated the work. The UI impact motivated moving the work off the IPC thread and caching by content revision.

---

## Decision

We use the active vault's in-memory graph, an asynchronous Tauri command, and a revision-keyed binary cache scoped to `VaultSession`.


```
get_graph
  └─ spawn_blocking
      ├─ matching session revision → return cached binary
      └─ cache miss → build from Vault + current flat tree, encode, cache
```

### 1. Build from in-memory graph and current tree

`build_graph_snapshot` receives the current `FlatTreeNode` slice from its caller. It derives note and folder nodes from the in-memory `Vault` and tree; it does not walk the filesystem or call `Path::exists()`. The command reuses the published flat-tree bytes only when their source graph revision matches the vault. If absent or stale, it rebuilds the tree on the blocking worker.

### 2. Graph-specific revisions

`Vault::graph_revision()` combines a note-graph revision and an `AssetIndex` revision. Note, tag/link, asset, and asset-relationship mutations advance the corresponding revision. `VaultSession` adds a tree-cache revision, advanced when a flat tree is published.

The graph cache key is `(note_graph_revision, asset_index_revision, tree_cache_revision)`. `GenerationToken` remains the vault-session lifetime/stale-worker guard; it is not the graph content version.

### 3. Asynchronous IPC command

`get_graph` is async and delegates snapshot construction and encoding to `tauri::async_runtime::spawn_blocking`, keeping the CEF browser IPC thread available while a cache miss is built.

### 4. Session-scoped binary cache

The active `VaultSession` owns the encoded snapshot cache. A cache miss is single-flight per session; the command checks the revision again after acquiring the build lock and only publishes newly encoded bytes if the session remains current and the revision has not changed.

Cache entries are created on demand, not pre-encoded during boot. No sub-millisecond IPC or end-to-end latency claim is made; response serialization and transport still take time.

---

## Consequences

### Positive
- Cache hits reuse the encoded graph until a note, asset, or tree revision changes.
- Cache misses run on a blocking worker rather than the CEF browser IPC thread.
- Snapshot derivation itself uses in-memory graph and supplied flat-tree data; a missing/stale tree may still require a filesystem walk on the worker.

### Negative / Tradeoffs
- Each active session retains one encoded graph byte buffer; memory usage scales with graph size. No 25k-vault memory measurement is recorded.
