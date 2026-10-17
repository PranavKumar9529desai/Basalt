# ADR-072: GraphSnapshotCache & Asynchronous Binary Delivery

- **Status:** Proposed / Accepted (2026-10-16)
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

### The Two Major Performance Defects

1. **Synchronous CEF Browser Thread Stalling:**
   Notice `pub fn get_graph` is synchronous. In Tauri with CEF (ADR-053), synchronous commands execute directly on CEF's browser IPC thread. All window events, keyboard navigation, tab switching, and rendering stall while `build_graph_snapshot` and `encode_graph_snapshot_binary` execute.
2. **The 50,000 Syscall Avalanche in `snapshot.rs:138`:**
   Inside `crates/basalt-vault/src/snapshot.rs`:
   ```rust
   let flat_tree = build_flat_tree(vault, root);
   ```
   To construct the graph snapshot, `snapshot.rs` executes:
   - 25,000 `metadata()` stat syscalls inside `path_timestamps`.
   - Recursive directory traversal of the filesystem for empty folders (`insert_disk_dirs`).
   - 25,000 `Path::exists()` syscalls to filter real files.
   - **Over 50,000 disk syscalls occur every single time the user opens the Graph tab.**
3. **Zero Caching:**
   There is zero caching for the binary graph. Switching back and forth between the Editor and Graph tabs causes a **300ms–600ms complete UI freeze every single time** on a 25k vault.

---

## Decision

We establish in-memory graph derivation, asynchronous IPC execution, and generational binary caching:

```
┌────────────────────────────────────────────────────────┐
│                      AppState                          │
│  cached_graph: Arc<Mutex<Option<(u64, Vec<u8>)>>>      │
│  graph_version: AtomicU64                              │
└────────────────────────────────────────────────────────┘
                           ▲
          Cache Hit (<0.5ms)│ Stale-While-Revalidate
                           ▼
                  pub async fn get_graph
                  (spawn_blocking worker)
```

### 1. Purge Filesystem Syscalls from `snapshot.rs`
- Delete `build_flat_tree(vault, root)` from `snapshot.rs`.
- Folder nodes, tag hubs, and note nodes are derived **purely in memory** from the note paths already cached in `Vault::note_paths()`.
- Eliminates 50,000 disk `stat` syscalls and directory traversals.

### 2. Granular `graph_version: AtomicU64`
- Add `graph_version: AtomicU64` to `AppState` (or `VaultSession`).
- Incremented strictly when note links, tags, or note paths are created, modified, or deleted (via write choke-point or watcher flushes).
- Decouples graph snapshot freshness from the root vault lifecycle `indexing_generation`.

### 3. Asynchronous IPC Command (`pub async fn get_graph`)
- Move `get_graph` from synchronous execution to `pub async fn get_graph` utilizing `tauri::async_runtime::spawn_blocking`.
- CEF's browser IPC thread is released immediately; graph compute runs on worker threads without stalling UI input.

### 4. Generational Binary Caching (`cached_graph`)
- `AppState` stores `cached_graph: Arc<Mutex<Option<(u64, Vec<u8>)>>>` (storing `(version, binary_bytes)`).
- When `get_graph` runs:
  ```rust
  if let Some((v, bytes)) = state.cached_graph.lock().as_ref() {
      if *v == state.graph_version.load(Ordering::Relaxed) {
          return Ok(tauri::ipc::Response::new(bytes.clone()));
      }
  }
  ```
- **Response Time:** Drops from 300ms–600ms down to **<0.5ms** on tab switches.
- Binary snapshots are pre-encoded in the background during boot and debounced watcher flushes.

---

## Consequences

### Positive
- **Instant Tab Switching:** Switching between Editor and Graph tabs renders in under 1ms with zero UI freeze.
- **Zero Disk Syscalls:** Removes 50,000 filesystem calls from graph generation.
- **Non-Blocking IPC:** Long graph computes run off the CEF browser thread.

### Negative / Tradeoffs
- Memory overhead of caching the binary graph snapshot in RAM (~2–4 MB for a 25k-note graph).
