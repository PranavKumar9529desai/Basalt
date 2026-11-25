# Electron migration

- Status: accepted

The desktop host is **Electron + an in-process Rust core via Node-API (`napi-rs`)**, replacing the embedded-Chromium host (§1). Renderer (sandboxed Chromium, React 19 + CodeMirror 6 + WebGL2 graph) reaches the core through `window.basalt.invoke(cmd, args)` from `packages/platform`, the sole transport; features never import Electron or Node directly. Electron main owns menu/window chrome, the single-instance lock, the RPC router, and privileged `asset://` handling — the host adapter (§8.1/§8.3) emulates each OS concern in one place: native dialogs, `shell.openPath`/`openExternal`, clipboard and lifecycle. Preload isolates via `contextBridge`. The Rust core (`libbasalt.node`, C-ABI) links all domain crates statically, with a zero-copy binary router for snapshots and Tokio + isolated Rayon pools. The single-instance behavior (a relaunch focuses the running window and exits cleanly) is now `app.requestSingleInstanceLock()` + `second-instance`; the custom TCP loopback relay is deleted.

## 8. Conformance status (verified 2026-11-02)

Seams: `packages/platform` exposes `invoke<T>`/`listen<T>` with a web fallback in tests; `crates/basalt-napi` exports JSON `invoke` and `invoke_binary` for snapshots (`get_vault_tree`, `get_graph`); `apps/desktop/src/main` owns only OS concerns. Conformance is verified for: transport adoption, unified command router, renderer ↔ core port, `utilityProcess.fork` core topology with crash respawn, host adapter, event path, addon outside ASAR, shared snapshot caches, watcher/event bounds, Rayon isolation, panic isolation, single instance and `asset://` media. Still open: graph FPS and webview TTI on the 25k fixture.

**Invariants:**
1. **Native addon outside ASAR** — ship via `electron-builder.yml` `extraResources → native/libbasalt.node`; resolve from `process.resourcesPath`; never extraction at runtime (TTI cost, antivirus false positives, `noexec`).
2. **No external buffer without accounting** — every Rust→V8 buffer is a runtime-owned copy or an accounted external view; `ipc_stats.boundaryCopies` reports the path.
3. **Shared snapshot caches, no per-read clone** — tree/graph caches hold `Arc<[u8]>`; a hit never materializes a `Vec` (`cacheClones == 0`).
4. **Watcher coalescing and bounded event queue** (Invariant 4) — coalesce bursts over a ~100 ms debounce, emit batch vectors through a bounded 64-slot channel with a single `Blocking` dispatcher; producers never block and a stalled renderer drops notifications instead of growing memory.
5. **Isolated Rayon pool** (Invariant 5) — `num_cpus - 1` background-nice threads; bridge Rayon to Tokio with `oneshot` so indexing cannot starve libuv or Chromium.
6. **Panic isolation at the C-ABI boundary** — every `#[napi]` entry runs in `catch_unwind`, turning panics into rejected promises; background loops guarded individually.
7. **Dedicated allocator** (§3, allocator invariant) — mimalloc with `local_dynamic_tls` (not `initial-exec`, which fails `dlopen` with `ERR_DLOPEN_FAILED`); `require()` of the addon must succeed without `GLIBC_TUNABLES`.

**Rejected — do not reintroduce:** the custom TCP single-instance server, loopback HTTP media server, software RGBA→PNG clipboard re-encoding, and embedded-runtime browser-info/Wayland workarounds. Deleting the old runtime had two live dependents: theme-generated Rust surfaces and the cache-clear script's `appId` read. Benchmarks wait on `vault://indexing-complete`, not tree shape — the tree snapshot mutates batch-by-batch and fires mid-index. `ThreadsafeFunction` cannot be bounded as an `#[napi]` parameter; bound on our side with a 64-slot `sync_channel` and one `Blocking` dispatcher.

**Dev-instance isolation amendment (2026-11-25):** While production remains strictly single-instance via `app.requestSingleInstanceLock()`, development and agent sessions support concurrent isolated dev instances via `bun run agent:dev`. Each dev instance runs with isolated `userData` (`BASALT_USER_DATA_DIR` directed to `~/.local/share/basalt-dev/<id>/user-data`), dedicated Vite/CDP ports, and a reflink vault copy. The custom TCP relay remains rejected; instance locking remains entirely owned by Chromium/Electron's lock within each instance's scoped `userData`.
