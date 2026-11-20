# ADR-091: Desktop Runtime Migration — Embedded Chromium → Electron + Node-API (napi-rs)

- **Status:** **Implemented** — runtime migration accepted 2026-10-31; conformance pass 2026-11-02. Performance verification still open: graph FPS and webview TTI on the 25k fixture.
- **Supersedes:** [ADR-053](053-pre-electron-runtime-migration.md) (retired runtime migration stub)
- **Related:** [ADR-027](../editor/027-embed-rendering.md) (embed rendering stub), [ADR-055](055-single-instance-focus-relay.md) (single-instance stub), [ADR-068](../cache-storage/068-bounded-media-server-pool-and-socket-timeouts.md) (media-server stub)
- **Conformance:** [§8](#8-conformance-status-verified-2026-11-02); audit narrative in [`docs/research/electron-napi-architecture-audit.md`](../../research/electron-napi-architecture-audit.md)

---

## 1. Context and Problem Statement

Basalt is an Obsidian-class desktop workspace: sub-16ms input latency, <800ms TTI, and sub-150ms search across 25,000+ notes. The desktop host progressed through three phases, each exposing a different engine trade-off:

| Era                                        | Runtime stack                         | Idle profile                   | 25k scaling                     |
| ------------------------------------------ | ------------------------------------- | ------------------------------ | ------------------------------- |
| 1. Project launch (to 2026-10-08)          | Pre-Electron host + system webview    | ~150–220 MB PSS, 2–3 processes | 1,500–2,000+ MB, unbounded leak |
| 2. Chromium host migration (to 2026-10-31) | Pre-Electron host + embedded Chromium | 825.6 MB PSS, 10 processes     | 1,027.3 MB PSS, flat (+201 MB)  |
| 3. Electron + napi-rs (now)                | Electron + Node-API (`napi-rs`)       | ~280–350 MB PSS target         | ~650–820 MB target              |

### 1.1 Failures of the system-webview era

Until 2026-10-08, Basalt used the platform webview on Linux. Idle memory looked low (~150 MB), but real workloads exposed engine failures:

1. **Unbounded memory inflation.** Under 25k-vault workloads, the engine's segregated heaps and browser cache model ballooned past 1.5–2.0 GB without returning pages to the OS (measured 581 MB in the system webview vs 240 MB in Electron).
2. **Missing codecs and media deadlocks.** System GStreamer failed on custom `asset://` protocols, forcing a loopback HTTP streaming server (retired with ADR-027/ADR-068).
3. **Wayland compositor desync.** DMA-BUF texture sharing with Mesa caused frame tearing and dropped graph frame rates to 15–20 FPS.

### 1.2 Failures of the embedded-Chromium era

The Chromium host removed engine variance and made 25k scaling flat (+201 MB), but introduced idle bloat and pre-release friction:

1. **The 10-process idle tax (825.6 MB PSS).** Chromium's service split ran network, storage, GPU, and four Linux zygote helpers as isolated processes, mapping the webview library across all ten.
2. **Input-routing timeouts.** An alpha IPC race between the native window and the view tree triggered `browser_info_manager "Timeout of new browser info response"`, stalling WebGL graph drags for 30 seconds.
3. **Fragile process singleton.** The runtime aborted with `SIGABRT` when launched twice, forcing a custom TCP loopback focus relay (retired with ADR-055).

---

## 2. Decision: Electron + Node-API (`napi-rs`)

Replace the embedded-Chromium host with an **Electron + Node-API in-process core**:

```
┌─────────────────────────────────────────────────────────────────────┐
│ 1. RENDERER (Chromium, sandboxed)                                   │
│    React 19 + CodeMirror 6 + WebGL2 graph                           │
│    Transport: window.basalt.invoke(cmd, args)                       │
├──────────────────────────────────┬──────────────────────────────────┤
│ 2. ELECTRON MAIN (Node.js)       │ 3. PRELOAD                       │
│    Menu + window chrome          │    contextBridge isolation       │
│    Single-instance lock          │    window.basalt bridge          │
│    RPC router                    │                                  │
├──────────────────────────────────┴──────────────────────────────────┤
│ 4. RUST CORE (`libbasalt.node` via napi-rs C-ABI)                   │
│    Single in-process boundary, all domain crates linked statically  │
│    mimalloc allocator + explicit trim                               │
│    Zero-copy binary router for snapshots                            │
│    Tokio workpool + isolated Rayon pool                             │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.1 Architectural seams

1. **Transport (`packages/platform`).** Exposes `invoke<T>` and `listen<T>`, binds `window.basalt` in production and a web fallback in tests. Features never import the Electron or Node runtime directly.
2. **Command router (`crates/basalt-napi`).** Two exports:
   - `invoke(cmd, payload) -> Result<Value>` for JSON/DTO commands.
   - `invoke_binary(cmd, payload) -> Result<Buffer>` for snapshots (`get_vault_tree`, `get_graph`).
3. **Host adapter (`apps/desktop/src/main/`).** Owns only OS concerns: native dialogs, `shell.openPath` / `openExternal`, app lifecycle (`app.requestSingleInstanceLock()`), window chrome, and the privileged `asset://` protocol.

---

## 3. Invariants and Safety Contracts

### Invariant 1: Native addon outside ASAR

OS loaders cannot map a `.node` library from inside an ASAR archive. Runtime extraction adds TTI latency, antivirus false positives, and `noexec` failures.

- **Contract:** the addon ships through `apps/desktop/electron-builder.yml` `extraResources → native/libbasalt.node`; `resolveAddon` resolves from `process.resourcesPath`. It never enters the ASAR.

### Invariant 2: No external buffer without accounting

Electron's V8 memory cage rejects external buffers, so napi-rs copies into a runtime-owned buffer.

- **Contract:** the addon must not depend on external buffers. Every Rust→V8 buffer is a runtime-owned copy, or an accounted external view if a future runtime permits one. `ipc_stats.boundaryCopies` reports the copy path.

### Invariant 3: Shared snapshot caches, no per-read clone

Cloning a snapshot on every request makes refresh cost proportional to payload size.

- **Contract:** tree and graph caches hold `Arc<[u8]>`; a cache hit never materializes a `Vec`. `ipc_stats.cacheClones` must be 0 on a hit; `boundaryCopies` is 1 under the V8 memory cage.

### Invariant 4: Watcher coalescing and bounded event queue

Raw filesystem bursts must not call `ThreadsafeFunction.call()` per file.

- **Contract:** coalesce through a 25–100 ms debounce, emit batch vectors through a bounded channel (64 slots) and a single `Blocking` dispatcher. Producers never block; a stalled renderer drops notifications instead of growing memory.

### Invariant 5: Isolated Rayon pool

Indexing 25k files in parallel can starve Node's libuv loop and Chromium's render thread.

- **Contract:** Rayon initializes with `num_cpus - 1` threads at background nice priority (`10` on Unix). Async queries bridge Rayon to Tokio with `tokio::sync::oneshot`.

### Invariant 6: Panic isolation at the C-ABI boundary

A Rust panic inside a native addon aborts the Electron main process.

- **Contract:** every exported `#[napi]` entry point runs inside `std::panic::catch_unwind`, turning panics into rejected promises. Background loops are guarded individually.

---

## 4. De-bloating: obsolete subsystems deleted

- **Custom TCP loopback single-instance server** — replaced by `app.requestSingleInstanceLock()` and the `second-instance` event.
- **Loopback HTTP media server** — replaced by `protocol.handle('asset')`, including byte-range seeking.
- **Software RGBA → PNG clipboard re-encoding** — replaced by Chromium's clipboard bridge.
- **Embedded-runtime browser-info and Wayland-scale workarounds** — deleted with the runtime.

---

## 5. Resource and performance metrics

| Metric                 |   System webview    | Embedded Chromium | Electron + napi-rs (target)  |
| ---------------------- | :-----------------: | :---------------: | :--------------------------: |
| Idle PSS (small vault) |   ~150 MB (leaks)   |     825.6 MB      |         ~280–350 MB          |
| Idle process count     |         2–3         |        10         |   3 (main, GPU, renderer)    |
| 25k vault memory       |   1,500–2,000+ MB   |    1,027.3 MB     |         ~650–820 MB          |
| 25k search latency     |   Distro variance   |      < 20 ms      |    < 15 ms (direct C-ABI)    |
| Graph FPS (25k nodes)  | 15–20 FPS (tearing) |   Drag stalled    | 60 FPS locked (ANGLE WebGL2) |
| Cold boot TTI          |       ~900 ms       |      ~723 ms      |           < 650 ms           |

### 5.1 Measured baseline (2026-11-02, Electron 45.2.1, 25,034 notes)

Full tables: [`docs/benchmark-stats.md` §12](../../benchmark-stats.md#12-electron-25k-baseline-2026-11-02-adr-091).

| Metric                           |                          Measured | Notes                                                                                       |
| -------------------------------- | --------------------------------: | ------------------------------------------------------------------------------------------- |
| Idle PSS (25k, warm cache)       |                      **435.8 MB** | 7 processes; Chromium always runs GPU, network, and helpers. The 3-process target is wrong. |
| Idle process count               |                             **7** | —                                                                                           |
| Cold index, 25k notes            |                       **15.85 s** | release addon, Rayon pool of 15 at nice 10; timed to `vault://indexing-complete`            |
| Warm boot (`boot_total`)         |           **84.7 ms** (Rust half) | cache load 191.4 ms; `set_vault` returns in 428 ms                                          |
| Cold `set_vault` return          |                        **133 ms** | indexing is detached, so the UI can paint while it runs                                     |
| `search_content` p50 / p95 / p99 |        **5.81 / 9.08 / 11.65 ms** | core round-trip, 200 queries                                                                |
| Core RSS after 25k index         | **162.9 MB warm / 253.7 MB cold** | ~90 MB transient indexer scratch                                                            |
| Flat-tree snapshot               |        **1,642,975 B in 1.86 ms** | `get_vault_tree`                                                                            |
| Graph FPS at 25k                 |                  **not measured** | needs the graph view foregrounded                                                           |
| Webview TTI                      |                  **not measured** | renderer `tti` marks exist; only the Rust half was captured                                 |

---

## 6. Conformance status (verified 2026-11-02)

| Seam                               | Status | Evidence                                                                                                          |
| ---------------------------------- | :----: | ----------------------------------------------------------------------------------------------------------------- |
| `packages/platform` sole transport |   ✅   | 99 files import `@workspace/platform`; zero old host-API imports or preload globals remain.                       |
| Unified command router             |   ✅   | JSON `invoke` plus `cached_binary` / `invoke_binary` in `crates/basalt-napi/src/commands/router.rs`.              |
| Renderer ↔ core port               |   ✅   | Main brokers `MessageChannelMain`; `packages/platform/src/corePort.ts` frames requests.                           |
| Core process topology              |   ✅   | `utilityProcess.fork` in `apps/desktop/src/main/coreHost.ts`; crash respawn and fresh port brokering implemented. |
| Host adapter                       |   ✅   | `apps/desktop/src/main/rpc/hostAdapter.ts` owns dialogs, shell, clipboard, window chrome.                         |
| Event path                         |   ✅   | Rust producers → bounded transport → core process → main → `webContents.send` → preload subscription.             |
| Native addon outside ASAR          |   ✅   | `extraResources → native/libbasalt.node`; resolver checks `process.resourcesPath/native/*`.                       |
| Shared snapshot caches             |   ✅   | `cached_tree` and `cached_graph_snapshot` hold `Arc<[u8]>`; cache hits serve the shared allocation.               |
| Watcher + event bounds             |   ✅   | 100 ms debounce, 400 ms max batch, 64-slot transport with `Blocking` dispatch and drop counter.                   |
| Rayon isolation                    |   ✅   | 15 threads on a 16-core host, nice 10, `basalt-rayon-*` names.                                                    |
| Panic isolation                    |   ✅   | `route_invoke` / `route_invoke_binary` wrap handlers in `FutureExt::catch_unwind`.                                |
| Single instance                    |   ✅   | `app.requestSingleInstanceLock()`; the custom relay is deleted.                                                   |
| `asset://` media                   |   ✅   | `protocol.handle('asset')`; the loopback media server is deleted.                                                 |

**Still open:** graph FPS and webview TTI on the 25k fixture. The `image` crate remains linked for asset saving even though the clipboard-specific re-encode is gone.

---

## 7. Build constraints learned during conformance

1. **The addon must use `local_dynamic_tls` for mimalloc.** mimalloc's default `initial-exec` TLS model makes a `dlopen`ed library demand its entire TLS image from glibc's static surplus. The measured image is 1776 B; `require()` failed with `ERR_DLOPEN_FAILED: cannot allocate memory in static TLS block`. Fixed with `mimalloc/local_dynamic_tls` + `libmimalloc-sys/local_dynamic_tls`. Verification: `node -e "require('./target/{debug,release}/libbasalt.node')"` must succeed with no `GLIBC_TUNABLES`.
2. **Deleting the old runtime had two live dependents.** `packages/theme/build.ts` emits generated Rust theme surfaces into `crates/basalt-napi/src/core/`; `scripts/platform/clear-cache.sh` reads `appId` from `apps/desktop/electron-builder.yml`.
3. **Benchmarks must wait on `vault://indexing-complete`, not on tree shape.** The flat-tree snapshot mutates batch-by-batch, so "tree stopped growing" fires mid-index and measures CPU contention instead of search latency.
4. **`ThreadsafeFunction` cannot be bounded when received as an `#[napi]` parameter.** Bound on our side: a 64-slot `sync_channel` plus one dispatcher thread in `Blocking` mode (`crates/basalt-napi/src/events.rs`).

---

## 8. Verification commands

```bash
# transport adoption
grep -rln "@workspace/platform" --include=*.ts --include=*.tsx apps packages | wc -l

# external buffer accounting
grep -rn "adjust_external_memory" --include=*.rs crates | wc -l

# Rayon isolation
grep -rn "rayon::ThreadPoolBuilder" --include=*.rs crates/basalt-napi/src | wc -l
grep -rn "setpriority" --include=*.rs crates/basalt-napi/src | wc -l

# allocator
grep -c "mimalloc" crates/basalt-napi/Cargo.toml crates/basalt-napi/src/lib.rs
grep -c "local_dynamic_tls" crates/basalt-napi/Cargo.toml

# event queue bound
grep -n "MAX_QUEUE\|ThreadsafeFunctionCallMode::Blocking" crates/basalt-napi/src/events.rs

# addon loads
node -e "require('./target/debug/libbasalt.node'); console.log('dlopen ok')"
```
