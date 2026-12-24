# Boot pipeline

> **Amended by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md) and [ADR-0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> runtime lifecycle is owned by app-lifetime `BasaltHost` + vault-lifetime
> `VaultRuntime`; the route-loader/React preboot/loader-hydration assumptions
> below are superseded. Rust two-tier boot, generationed `BootStage`, RCU
> `VaultSession`, and the early-IPC boot kickstart remain.

- Status: accepted
- Absorbs: ADR-054, ADR-064, ADR-065, ADR-075, ADR-081

Boot branches once on cache state. A warm vault probes the `redb` header (which also carries the note count) and moves everything else to a background thread; a cold miss lets that background loader own the walk and fused indexing.

Readiness is one generation-stamped `BootStage`, not a handshake. A vault switch is a lifecycle boundary: bump the generation, claim booting, clear vault/search/db state, install the new `WorkspaceDb`, start the watcher off the IPC thread, then publish Ready for that generation.

Active vault resources live in one RCU-swapped `VaultSession` with `parking_lot` locks; generation tokens invalidate stale sessions so late indexers and watchers cannot touch the active vault. The session owns the `ChangePublisher` and the absolute revision; a new generation gets a new publisher.

Landed optimizations: (§1) the cold scan leaves `mtime`/`ctime` unset, eliminating per-file `stat` calls; (§6) Wasmtime uses one shared compilation cache.

The entry graph stays editor-free via `@workspace/editor/pure`; `boot` and tree IPC start at document head through a one-shot token; secondary command registration is deferred past first paint. The `assertCleanEntryPreload` build gate enforces the zero-leak rule.

**Invariants:**
- The preboot lane claims `BootStage::Booting { generation }`; `boot` waits (1 ms poll, 10 s cap) for `Ready` of its own generation. A superseded pipeline never writes `Ready` or overwrites state.
- The route loader fires `invoke("boot")` and `invoke("get_vault_tree")` concurrently; tree bytes stay out of the boot payload (`slim()`).
- Settings and workspace are hydrated in the loader before first render, so the first React commit is the final layout.
- Editor chunk prefetch fires on `boot_resolved` only when a markdown tab will be opened.
- Workspace state is owned by `WorkspaceDb`, not `AppState` (ADR-056).
- Opening a note reads from disk; it never awaits `AppState.vault`. Keystrokes dispatch no React state, no Zustand notifications, no IPC.
- No skeleton placeholders or pulsing gray cards for the workspace window, ribbon, tab strip, leaf header or editor pane. The only exception is the `FileTree` in the left dock during a cold 25k-note walk; warm boots render real tree nodes on frame 1.

**Rejected — do not reintroduce:**
- `madvise` / `posix_fadvise` on `VaultDb`: `redb` uses `pread(2)` / `ReadFile` with its own userspace LRU, not mmap; `posix_fadvise` does not exist on macOS or Windows.
- Creating the Electron window `visible: true`: Chromium 152 races native window mapping with GPU compositor init, causing a 250–500 ms white flash. The window must start hidden and be revealed after the dark splash paints.
