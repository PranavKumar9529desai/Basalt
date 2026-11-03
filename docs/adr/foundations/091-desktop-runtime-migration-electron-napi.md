# ADR-091: Desktop Runtime Migration: Tauri CEF / WebKitGTK -> Electron + Node-API (napi-rs)

- **Status:** **Partially Implemented** (accepted 2026-10-31; conformance pass 2026-11-02) — runtime migration, event path, allocator, Rayon isolation, bounded event queue, `packages/platform` adoption (zero Tauri API surface), dead-code cutover, core process in `utilityProcess`, renderer ↔ core port, endpoint table + generated TS contract, and the 25k baseline all landed. **Remaining:** graph FPS and webview TTI on the 25k fixture (§8.5 item 5). Next-phase pickup: [`docs/electron-data-plane-plan.md` §10](../../electron-data-plane-plan.md#10-handoff--next-phase). See §8.
- **Conformance:** per-item checklist in [§8](#8-conformance-status-verified-2026-11-02); audit narrative in [`docs/research/electron-napi-architecture-audit.md`](../../research/electron-napi-architecture-audit.md)
- **Deciders:** Basalt Core
- **Supersedes:** [ADR-053: WebKitGTK -> Tauri 3-alpha + CEF Migration](053-tauri3-alpha-cef-migration.md)
- **Consulted:** VS Code Architecture (`ipc.ts` / `ipc.mp.ts`), 1Password 8 Architecture (Rust Core + Electron via `typeshare`/`napi-rs`), Figma Desktop (Native engine + ANGLE), Obsidian 1.14 Desktop Architecture (`entry.js` recovered bundle)

---

## 1. Context and Problem Statement

Basalt is an Obsidian-class desktop workspace: sub-16ms input latency, <800ms TTI, and sub-150ms search across 25,000+ notes. The desktop runtime host has progressed through three evolutionary phases, each revealing specific engine-level trade-offs:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       The Desktop Host Evolution                            │
├───────────────────┬───────────────────┬───────────────────┬─────────────────┤
│ Era               │ Runtime Stack     │ Idle Profile      │ 25k Scaling     │
├───────────────────┼───────────────────┼───────────────────┼─────────────────┤
│ 1. Project Launch │ Tauri + WebKitGTK │ ~150–220 MB PSS   │ 1,500–2,000+ MB │
│    (to 2026-10-08)│ (System webview)  │ (2–3 processes)   │ Unbounded leak  │
├───────────────────┼───────────────────┼───────────────────┼─────────────────┤
│ 2. ADR-053 CEF    │ Tauri 3-alpha +   │ 825.6 MB PSS      │ 1,027.3 MB PSS  │
│    (to 2026-10-31)│ CEF Chromium 154  │ (10 processes)    │ Flat (+201 MB)  │
├───────────────────┼───────────────────┼───────────────────┼─────────────────┤
│ 3. ADR-091 (Now)  │ Electron +        │ ~280–350 MB PSS   │ ~650–820 MB PSS │
│    Target         │ napi-rs C-ABI     │ (3 processes)     │ Bounded & Fast  │
└───────────────────┴───────────────────┴───────────────────┴─────────────────┘
```

### The Failures of Era 1: WebKitGTK (`wry`)
Until 2026-10-08, Basalt used WebKitGTK on Linux. While idle memory appeared deceptively low (~150 MB), real-world workloads exposed fundamental engine failures:
1. **Unbounded Memory Inflation:** Under 25k-vault workloads, JavaScriptCore's `bmalloc`/`libpas` segregated heaps and default `WEBKIT_CACHE_MODEL_WEB_BROWSER` ballooned past 1.5–2.0 GB without returning pages to the OS (verified in upstream `tauri#5889` where WebKitGTK used 581 MB vs Electron's 240 MB).
2. **Missing Codecs & GStreamer Deadlocks:** System GStreamer failed on custom `asset://` protocols, forcing Basalt to build a loopback HTTP streaming server (ADR-027, ADR-068).
3. **Wayland Compositor Desync:** Wayland DMA-BUF texture sharing with Mesa caused severe frame tearing and dropped graph frame rates to 15–20 FPS.

### The Failures of Era 2: Tauri 3-alpha + CEF (ADR-053)
To resolve WebKitGTK's engine variance, ADR-053 adopted Tauri 3-alpha with `tauri-runtime-cef` (Chromium 154). While 25k scaling became rock-solid (+201 MB flat), CEF introduced severe idle bloat and pre-release friction:
1. **The 10-Process Idle Tax (825.6 MB PSS):** Chromium's "Serviceification" ran the Network Service (63.9 MB), Storage Service (13.1 MB), GPU Process (163.4 MB), and 4 Linux Zygote helpers (81.8 MB) as isolated OS processes, mapping `libcef.so` across all 10 processes.
2. **Input Routing Timeouts (ADR-053 §Negative 3):** An alpha IPC race between Tauri's native window and CEF's view tree triggered `browser_info_manager "Timeout of new browser info response"`, causing mouse drag gestures on the WebGL graph to stall at 30 seconds.
3. **Fragile Process Singleton:** CEF crashed with `SIGABRT` (`WebviewRuntimeNotInstalled`) when launched twice, forcing Basalt to engineer 300 lines of custom TCP loopback sockets for single-instance focus relay (ADR-055).

---

## 2. Comparative Analysis: World-Class Desktop Architectures

To establish a permanent, reliable desktop architecture, we audited the engineering blueprints of the four highest-performing desktop applications in the industry:

### 2.1 Visual Studio Code (Microsoft)
* **Process Model:** Strict 3-tier model: 1 Main Process (Node.js), 1 GPU Process, 1 Renderer Process (Monaco UI), and isolated worker/extension host processes.
* **IPC Transport (`vscode:message`):** VS Code rejects raw `ipcRenderer.send`/`on`. Communication is multiplexed over named channels via `IChannel` and `IServerChannel` (`src/vs/base/parts/ipc/common/ipc.ts`).
* **Binary RPC (`VSBuffer`):** Data payloads travel as typed `Uint8Array` wrappers. JSON serialization is bypassed for file I/O, search results, and text buffers.
* **Viewport Virtualization:** The file explorer never passes 50,000 files to the renderer; the backend model maintains the tree and the UI renders a windowed slice of ~40 DOM nodes.

### 2.2 1Password 8 (AgileBits)
* **The Shared Rust Core:** 1Password moved 100% of business logic, cryptography, vault indexing, and search into a compiled Rust library (`1password-core`).
* **Electron as the UI Shell:** 1Password rejected OS native webviews (WebKitGTK/WebView2) because rendering inconsistencies and platform-specific bugs degraded cross-platform quality.
* **Node-API (`napi-rs`) In-Process Bridge:** Instead of running a Rust sidecar process over localhost HTTP/pipes, 1Password compiles Rust into a `.node` dynamic library loaded directly into Electron's Node.js main process.
* **Unified RPC Dispatcher:** Rather than registering dozens of `ipcMain.handle` endpoints, Electron exposes a single request router (`handleRequest(method, params)`), eliminating IPC glue boilerplate.

### 2.3 Figma Desktop
* **Native C++/Rust Engine + Chromium:** Figma runs its core vector graphics and document model in compiled native code (C++/Rust compiled to WebAssembly/Native), rendering to an unthrottled WebGL/Skia pipeline.
* **Direct GPU Acceleration:** Relies on Chromium's ANGLE translation layer to guarantee uniform 60–120 FPS hardware acceleration across NVIDIA, AMD, Intel, and Wayland/X11 without OS driver desyncs.

### 2.4 Obsidian (Dynalist Inc.)
* **Frameless Chrome:** Disables the OS application menu (`menuBarVisible = false`) and relies on `titleBarStyle: 'hidden'` with custom CSS window drag regions.
* **Chromium Performance Flags:** Appends `enable-features=SharedArrayBuffer,NetworkServiceInProcess`, `use-gl=angle`, and `enable-gpu-rasterization` at boot.
* **Architectural Weakness:** Obsidian runs its compute (Canvas2D graph, fuzzy search, Markdown AST parsing) in single-threaded JavaScript, which is why it lags on 25k-note vaults.

---

## 3. The Decision: Basalt Electron + `napi-rs` Architecture

We replace the Tauri CEF runtime with an **Electron + Node-API (`napi-rs`) in-process core architecture**.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                     Basalt Electron Architecture (ADR-091)                  │
├─────────────────────────────────────────────────────────────────────────────┤
│ 1. RENDERER PROCESS (Chromium Webview — Sandboxed)                          │
│    • React 19 UI + CodeMirror 6 (Uncontrolled) + WebGL2 Graph Engine        │
│    • Windowed Viewport Queries (ADR-071, ADR-074)                           │
│    • Transport: window.basalt.invoke(cmd, args)                             │
├──────────────────────────────────────┬──────────────────────────────────────┤
│ 2. ELECTRON MAIN PROCESS (Node.js)   │ 3. PRELOAD SCRIPT                    │
│    • Menu.setApplicationMenu(null)   │    • contextBridge isolation         │
│    • autoHideMenuBar: true           │    • window.basalt bridge            │
│    • Single-Instance Lock (Native)   │    • __TAURI_INTERNALS__ shim       │
│    • Unified RPC Router:             │                                      │
│      ipcMain.handle("basalt:invoke") │                                      │
├──────────────────────────────────────┴──────────────────────────────────────┤
│ 4. RUST NATIVE ENGINE (libbasalt.node via napi-rs C-ABI)                   │
│    • Single In-Process C-ABI Boundary (< 50 ns call overhead)               │
│    • Statically links all 13 domain crates (basalt-vault, search, graph)   │
│    • Global Allocator: mimalloc with explicit mi_collect() trim hooks       │
│    • Zero-Copy Binary Router: invoke_binary() for ArrayBuffer handoffs      │
│    • Off-Thread Workpools: Tokio multi-threaded + Dedicated Rayon Pool      │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Architectural Seams

1. **The Transport Seam (`packages/platform`):**
   Exposes `PlatformBridge` (`invoke<T>`, `listen<T>`). Binds `window.basalt` (the preload bridge) with a Web fallback for tests/browser preview. Existing React features (`features/search`, `features/vault`, `packages/editor`) remain completely decoupled from the underlying desktop shell.

2. **The Unified Command Seam (`crates/basalt-napi`):**
   Eliminates the "whack-a-mole" registration anti-pattern. Rust exposes two primary functions:
   * `invoke(cmd: String, payload: Value) -> Result<Value>`: Routes all structured JSON/DTO commands.
   * `invoke_binary(cmd: String, payload: Value) -> Result<Buffer>`: Serves zero-copy binary buffers (`get_vault_tree`, `get_graph`).

3. **The Host Adapter Seam (`apps/desktop/src/main/`):**
   Electron main process handles only OS-specific concerns:
   * Native dialogs (`dialog.showOpenDialog`)
   * Shell operations (`shell.openPath`, `shell.openExternal`)
   * App lifecycle (`app.requestSingleInstanceLock()`, quit flush barriers)
   * Window chrome (`menuBarVisible = false`, ANGLE flags)

---

## 4. Invariants and Safety Contracts

### Invariant 1: ASAR Native Extraction Prohibition
OS dynamic loaders (`dlopen`, `LoadLibraryExW`) cannot map libraries from within an uncompressed ASAR archive. Runtime extraction to `/tmp` causes TTI lag (100–250ms), antivirus dropper false-positives, and `noexec` permission crashes on enterprise Linux.
* **Contract:** The native addon is declared in `apps/desktop/electron-builder.yml` under `extraResources` (`native/libbasalt.node`) and resolved from `process.resourcesPath`, so it never enters the ASAR.
* **As implemented (2026-11-02):** `apps/desktop/electron-builder.yml` ships the addon via `extraResources → native/libbasalt.node`, i.e. `resources/native/` rather than `app.asar.unpacked/native/`. Intent (outside the archive, `dlopen`-able) is satisfied; the mechanism differs from the text above and the resolver (`apps/desktop/src/main/coreHost.ts` `resolveAddon`) checks both locations. Update the contract wording if `extraResources` stays the mechanism.

### Invariant 2: No External Buffer Without Accounting
Wrapping Rust memory via `napi_create_external_buffer` hides its size from V8 (the wrapper object is 48 bytes), preventing GC scheduling and leaking `mimalloc` pages. **Electron's V8 memory cage rejects external buffers**, so napi-rs copies into a runtime-owned buffer and there is no external allocation to account for.
* **Contract:** the addon must not depend on external buffers. Every Rust→V8 buffer is a runtime-owned copy, or — if a future runtime permits an external view — an accounted one (`napi_adjust_external_memory(+bytes)` on allocation, `-bytes` in the finalizer). `ipc_stats.boundaryCopies` reports the copy path so a silent fallback cannot hide.

### Invariant 3: Shared Snapshot Caches, No Per-Read Clone
Cloning a snapshot out of its cache on every request makes a refresh cost proportional to the payload, and a cache replaced mid-read used to risk a use-after-free.
* **Contract:** tree and graph caches hold `Arc<[u8]>` and a cache hit never materializes a `Vec`. The two boundary copies are budgeted separately: `ipc_stats.cacheClones` must be 0 on a hit and `boundaryCopies` is 1 (V8 memory cage). In-process, the `Arc` refcount keeps the bytes alive while a V8 view exists; after the `utilityProcess` cutover the generation guards staleness only.

### Invariant 4: File Watcher Coalescing & Event Loop Protection
Raw `notify` filesystem bursts (e.g. `git checkout` modifying 10,000 files) must never call `ThreadsafeFunction.call()` individually. Flooding Node's libuv loop causes unhandled queue memory spikes and stalls the UI.
* **Contract:** The file watcher must coalesce changes through an internal 25ms debounce buffer, emitting batch vectors (`Vec<FileEvent>`) into a `ThreadsafeFunction` configured with `MaxQueueSize: 64`.

### Invariant 5: Isolated Rayon Priority
Basalt's Rayon pool indexes 25,000 files in parallel. Running Rayon across all CPU cores at standard priority starves Node's libuv event loop and Chromium's render thread.
* **Contract:** Rayon must be initialized with `(num_cpus - 1)` threads at background nice priority (`10` on Unix). Async queries must bridge Rayon compute to Tokio using `tokio::sync::oneshot` channels.

### Invariant 6: Rust Panic Catching at the C-ABI Boundary
A panic in Rust inside a Node native addon aborts the entire Electron main process (`panic = "abort"`).
* **Contract:** Every exported `#[napi]` entry point must execute within `std::panic::catch_unwind`, transforming Rust panics into structured `napi::Error` instances that reject the JavaScript Promise gracefully.

---

## 5. De-bloating: Obsolete Subsystems Deleted

By consolidating into Electron + `napi-rs`, the following complex workarounds engineered for WebKitGTK and CEF are permanently deleted:

1. **Custom TCP Loopback Single-Instance Server (ADR-055):** ~300 lines of socket server in `core/single_instance.rs` deleted in favor of native `app.requestSingleInstanceLock()`.
2. **HTTP Loopback Media Server (ADR-027, ADR-068):** `server.rs` deleted in favor of Electron's native `protocol.handle('asset')`, which handles HTTP 206 byte-range seeking natively.
3. **Software RGBA $\rightarrow$ PNG Re-encoding (ADR-041):** `image` crate dependency and CPU re-encoding deleted in favor of Chromium's C++ `clipboard.readImage().toPNG()`.
4. **CEF Browser Info Workarounds (ADR-053):** Mouse drag timeouts and Wayland scale bridges eliminated.

---

## 6. Concrete Resource & Performance Metrics

| Metric | Tauri WebKitGTK | Tauri CEF (Measured) | Electron + napi-rs (Target) |
|---|:---:|:---:|:---:|
| **Idle PSS (Small Vault)** | ~150 MB (Leaks) | 825.6 MB | **~280–350 MB** |
| **Idle Process Count** | 2–3 | 10 | **3** (Main, GPU, 1 Renderer) |
| **25k Vault Memory** | 1,500–2,000+ MB | 1,027.3 MB | **~650–820 MB** |
| **25k Search Latency** | Distro variance | < 20 ms | **< 15 ms** (Direct C-ABI) |
| **Graph FPS (25k Nodes)** | 15–20 FPS (Tearing) | Drag Stalled (ADR-053) | **60 FPS locked (ANGLE WebGL2)** |
| **Cold Boot TTI** | ~900 ms | ~723 ms | **< 650 ms** |

### 6.1 Measured baseline (2026-11-02, Electron 45.2.1, 25,034 notes)

First real numbers for this ADR. Full tables and reproduce commands:
[`docs/benchmark-stats.md` §12](../../benchmark-stats.md#12-electron-25k-baseline-2026-11-02-adr-091).

| Metric | Target (above) | Measured | Notes |
|---|---:|---:|---|
| Idle PSS (25k, warm cache) | ~280–350 MB | **435.8 MB** | 7 processes, not 3 — Chromium always runs GPU + network + helpers. Target needs correcting. |
| Idle process count | 3 | **7** | — |
| Cold index, 25k notes | not stated | **15.85 s** | release addon, Rayon pool of 15 (nice 10); timed to the indexer's `vault://indexing-complete` |
| Warm boot (`boot_total`) | < 650 ms TTI | **84.7 ms** (Rust half) | cache load 191.4 ms; `set_vault` returns in 428 ms |
| Cold `set_vault` return | — | **133 ms** | indexing detached, so the UI can paint while it runs |
| `search_content` p50 / p95 / p99 | < 15 ms | **5.81 / 9.08 / 11.65 ms** | core round-trip, 200 queries |
| Core RSS after 25k index | — | **162.9 MB warm / 253.7 MB cold** | ~90 MB is transient indexer scratch; 277.2 MB cold after 200 searches + `mi_collect` |
| Flat-tree snapshot | — | **1,642,975 B in 1.86 ms** | `get_vault_tree` |
| Graph FPS at 25k | 60 FPS locked | **not measured** | needs the graph view foregrounded |
| Webview TTI | < 650 ms | **not measured** | renderer `tti` marks exist; only the Rust half was captured |

---

## 7. Phased Implementation Roadmap

Status markers verified 2026-11-02 (see [§8](#8-conformance-status-verified-2026-11-02)): ✅ done · ⚠️ partial · ❌ not started.

* **Phase 1: Dual-Harness Foundation (Completed in worktree `Basalt-electron`):**
  - ✅ Scaffold `packages/platform` transport seam. *(scaffolded; **adopted by 0 files** — see §8)*
  - ✅ Compile `crates/basalt-napi` cdylib with `mimalloc` and core commands. *(linked 2026-11-02 with `local_dynamic_tls` — see §8.7)*
  - ✅ Scaffold `apps/desktop` with ANGLE hardware acceleration flags.
  - ✅ Verify Node.js in-process execution and basic Electron boot.
* **Phase 2: Unified Dispatcher & UI Polish:**
  - ✅ Strip OS application menu (`Menu.setApplicationMenu(null)`).
  - ✅ Implement single `dispatch` and `dispatch_binary` RPC routers in `basalt-napi`.
  - ✅ Wire `get_graph` binary buffer endpoint to unlock 60 FPS WebGL graph.
* **Phase 3: Full Subsystem Parity & Verification:**
  - ⚠️ Route remaining visual views (Canvas, Drawing, Kanban, Calendar) through `basalt-napi`. *(routes exist in the router; behavioral parity unverified)*
  - ❌ Run `scripts/bench/resource-report.ts` against the 25,000-note vault fixture to empirically verify the ~300 MB idle footprint and <20ms search latency. *(every number in §6 is still a target, not a measurement)*
* **Phase 4: Clean Cutover:**
  - ❌ Remove `crates/basalt-napi` and obsolete runtime adapters. *(directory still on disk — not a workspace member, so unbuilt; `packages/platform` still unused; Tauri-shaped shims still shipped)*
  - ⚠️ Update root build scripts (`bun run dev`, `bun run build`). *(package renamed `desktop`, all `@tauri-apps/*` deps and `tauri build` scripts removed; the directory itself is still `apps/desktop`, so root scripts and `vitest.config.ts` keep that path)*

---

## 8. Conformance Status (verified 2026-11-02)

**Verification basis:** working tree at commit `55231488` (branch `feat/electron-napi`). Every row below was checked by grep/read of the current tree, not inferred from the plan. Narrative analysis, including severity and fix sequencing: [`docs/research/electron-napi-architecture-audit.md`](../../research/electron-napi-architecture-audit.md).

Legend: ✅ conformant · ⚠️ partial · ❌ absent.

**Landed in the 2026-11-02 conformance pass** (all verified, see §8.6): mimalloc
global allocator + `mi_collect` trim (with the `local_dynamic_tls` build fix,
§8.7.1); isolated Rayon pool (15 threads, nice 10 on a 16-core host); bounded
64-slot event transport with `Blocking` dispatch; real `plugin:event\|listen`
registration in the preload (all 15 app subscriptions now reach handlers);
`trim_memory()` wired to window blur and post-indexing; `crates/basalt-macros`,
`core/single_instance.rs`, and `crates/basalt-napi/` deleted with their two live
dependents repointed.

**Still open:** `packages/platform` adoption (§8.1), Invariants 2 and 3 (§8.2),
the Tauri-shaped host-command shim (§8.3 last row), and the 25k measurement (§8.4).

### 8.1 Architecture seams (§3.1)

| Seam | Status | Evidence |
|---|:---:|---|
| Transport seam `packages/platform` | ✅ | Sole transport. 93 files import `@workspace/platform`; **0 `@tauri-apps/*` imports**, **0 `__TAURI*` references**, **0 `plugin:*` command strings** remain in the repo. The package owns `invoke`, `listen`, `convertFileSrc`, `openUrl`, `openPath`, `clipboard` (text/HTML/image) and `getCurrentWindow`, and imports nothing from `apps/` (dependency direction: apps → packages). |
| Unified command seam | ✅ | JSON `invoke` (control) plus `cached_binary` / `invoke_binary` (snapshots): `crates/basalt-napi/src/lib.rs` → `commands/router.rs`. |
| Binary router (`get_graph`, `get_vault_tree`) | ✅ | `commands/router.rs:481` (`route_invoke_binary`); cache hits served by `cached_binary`, misses by `invoke_binary`. |
| Renderer ↔ core port | ✅ | Main brokers a `MessageChannelMain`; the preload hands the renderer end over after a `core-ready` signal; `packages/platform/src/corePort.ts` frames requests. Probe: `coreBulk("get_vault_tree")` returned 1,642,975 bytes from the core (`[Core] port ... hit`). |
| Core process topology | ✅ | `utilityProcess.fork` from `apps/desktop/src/main/coreHost.ts`; the child loads the addon (`apps/desktop/src/core/index.ts`) and main no longer requires it. Crash respawn + fresh port brokering implemented; a crash was observed and recovered during verification. |
| Host adapter (dialogs, shell, clipboard, window chrome) | ✅ | `apps/desktop/src/main/rpc/hostAdapter.ts` |
| Event emission → renderer | ✅ | Rust producers → bounded transport (`events.rs`: 64-slot channel, `Blocking` dispatcher) → core process → `process.parentPort` → main → `webContents.send` → preload subscription. Envelopes cross the N-API seam as `serde_json::Value` (no `to_string` / `JSON.parse`). Verified by probe: 3 events / 2 topics delivered from a real vault boot. |

### 8.2 Invariants (§4)

| # | Invariant | Status | Evidence |
|---|---|:---:|---|
| 1 | Native `.node` outside ASAR | ✅ (different mechanism) | `apps/desktop/electron-builder.yml` — `asar: true` + `extraResources → native/libbasalt.node`; resolver checks `process.resourcesPath/native/*` (`apps/desktop/src/main/coreHost.ts` `resolveAddon`). Contract text says `asarUnpack`; intent is met. |
| 2 | No external buffer without accounting | ✅ | Electron's V8 memory cage rejects external buffers, so napi uses `napi_create_buffer_copy`; there is nothing external to account. `ipc_stats.boundaryCopies` counts the copy path. The contract would only bind if the app dropped memory-cage protections, which it must not. |
| 3 | Shared snapshot caches, no per-read clone | ✅ | `cached_tree` and `cached_graph_snapshot` hold `Arc<[u8]>`; a hit serves the shared allocation. `ipc_stats.cacheClones` counts materialization clones separately from `boundaryCopies` (1 under the memory cage). |
| 4 | Watcher coalescing + bounded event queue | ✅ | Coalescing upstream (`crates/basalt-vault/src/watcher.rs` — 100 ms debounce, 400 ms max batch latency) **and** a bounded transport downstream: `crates/basalt-napi/src/events.rs` uses a 64-slot channel (`MAX_QUEUE`), a single dispatcher thread calling the `ThreadsafeFunction` in `Blocking` mode, and `try_send` on the producer side with a drop counter. Producers never block; a stalled renderer drops notifications instead of growing memory. Verified by probe (`event_queue_stats`: `capacity 64`). |
| 5 | Isolated Rayon pool (`num_cpus - 1`, nice 10) | ✅ | `init_worker_pool()` in `crates/basalt-napi/src/lib.rs` builds the global pool with `cores - 1` threads, `basalt-rayon-*` names, and `setpriority(PRIO_PROCESS, 0, 10)` inside each worker. Called from `init_app()` before any boot work. Verified by probe on a 16-core host: 15 threads, niceness 10 for all. |
| 6 | Rust panic catching at the C-ABI boundary | ✅ | `panic = "unwind"` (`Cargo.toml`); `route_invoke` and `route_invoke_binary` wrap the handler future in `FutureExt::catch_unwind` and turn the payload into a rejected promise (`crates/basalt-napi/src/commands/router.rs`). The three background loops are guarded too: the search flusher keeps ticking, the watcher batch callback returns after logging, and the folder-refresh thread resets its in-flight flag on panic (`core/watcher.rs`). A `SIGSEGV` still costs the core process, which the supervisor restarts. |

### 8.3 De-bloating (§5) and dead code

| Item | Status | Evidence |
|---|:---:|---|
| `mimalloc` global allocator (§3 architecture box) | ✅ | `#[global_allocator] mimalloc::MiMalloc` in `crates/basalt-napi/src/lib.rs`; `mi_option_set(purge_delay, 0)` at `dlopen` via `#[ctor]`. **Required a non-obvious build flag:** the addon must link mimalloc with `local_dynamic_tls`, because mimalloc's default `initial-exec` TLS model makes the whole TLS image demand a static block and `dlopen` then fails with *"cannot allocate memory in static TLS block"* (measured 1776 B image vs ~1.6 KB glibc surplus) — the app would have been unable to load its own engine. See §8.7. |
| `trim_memory()` actually invoked | ✅ | `trim_memory()` calls `mi_collect(true)` + `malloc_trim(0)`. After the core moved to a `utilityProcess`, main sends `coreHost.trim()` on window blur and 2 s after `vault://indexing-complete`; the allocator lives in the child, so the message crosses the process boundary. |
| TCP loopback single-instance server deleted (§5.1) | ✅ | `core/single_instance.rs` deleted, module declaration removed. Electron's `app.requestSingleInstanceLock()` is the only implementation. |
| HTTP loopback media server deleted (§5.2) | ✅ | No media server module remains; `protocol.handle('asset')` in `apps/desktop/src/main/protocol.ts`. |
| Software RGBA→PNG re-encode deleted (§5.3) | ⚠️ | `image` crate still linked and used in the asset-save path (`commands/assets/save/`). The clipboard-specific workaround is gone, but the dependency was not dropped. |
| `crates/basalt-macros` (`#[command]` proc macro) | ✅ deleted | Crate removed from the workspace and from `basalt-napi`'s dependencies; the `crate::tauri::command` re-export is gone. It was a no-op macro with 0 annotations. |
| `crates/basalt-napi/` removed | ✅ deleted | Directory removed. Two live references had to be repointed first: `packages/theme/build.ts` now emits `theme_surfaces_generated.rs` into `crates/basalt-napi/src/core/` (build re-run: 163 vars / 76 themes), and `scripts/clear-cache.sh` reads `appId` from `apps/desktop/electron-builder.yml` instead of `tauri.conf.json`. |
| Tauri-shaped preload/shim removed | ✅ | `preload/index.ts` now exposes exactly one surface — `window.basalt` (`invoke`, `listen`, `platform`) — with no `__TAURI_INTERNALS__` / `__TAURI_EVENT_PLUGIN_INTERNALS__`. `hostAdapter.ts` implements first-party commands (`host_open_url`, `host_open_path`, `host_clipboard_*`, `host_window`) and the `plugin:*` string router is deleted, including the resource-id (`rid`) image protocol. `apps/desktop/package.json` dropped all `@tauri-apps/*` deps and its name is now `desktop`. |

Verified Tauri runtime absence: `grep -c '^name = "tauri' Cargo.lock` → **0**; `tauri` is not a dependency of any workspace crate. The UI is fully Chromium/Electron; only naming, command strings, and the Rust type facade remain.

### 8.4 Metrics (§6)

⚠️ **Partially measured.** The 2026-11-02 run on a 25,034-note vault produced
idle PSS (435.8 MB / 7 processes), warm boot (84.7 ms Rust + 191.4 ms cache
load), cold index (7.42 s), and `search_content` latency (p50 5.81 ms, p95
9.08 ms) — recorded in [`docs/benchmark-stats.md` §12](../../benchmark-stats.md#12-electron-25k-baseline-2026-11-02-adr-091).
**Not yet measured:** graph FPS at 25k and webview TTI (nav → first painted
frame). Idle PSS landed at 435.8 MB against a 280–350 MB target, so the §6
target itself is wrong for Electron's fixed helper processes — correct the
number rather than treating the app as over budget.

### 8.5 Definition of "complete" for this ADR

This ADR may be marked **Implemented** only when all of the following hold:

1. ✅ `packages/platform` is the sole transport used by app code — zero `@tauri-apps/*` imports, zero `__TAURI_INTERNALS__` references (verified 2026-11-02).
2. ✅ All six §4 invariants are ✅ — as reworded for the platform: no external buffers without accounting, `Arc`-shared snapshot caches with zero per-read clones, bounded event queue, isolated Rayon pool, panic isolation.
3. The event path is end-to-end: a Rust `emit` reaches a renderer subscription, proven by the behavioral probe (external file change → tree row refresh).
4. §5 dead code is deleted: `crates/basalt-macros`, `core/single_instance.rs`, `crates/basalt-napi/`, Tauri npm dependencies, Tauri build scripts.
5. ⚠️ §6 numbers are **measured** on the 25k fixture and recorded in `docs/benchmark-stats.md` — idle PSS, boot, cold index and search are done (§8.4); graph FPS and webview TTI are still missing.

### 8.6 Re-verification commands

```bash
# seam adoption — today 94 files / 1 file; target: @tauri-apps 0, platform > 1
grep -rln "@tauri-apps/" --include=*.ts --include=*.tsx apps packages | wc -l
grep -rln "@workspace/platform" --include=*.ts --include=*.tsx apps packages | wc -l

# invariant 2 — today 0; target: >= 2 (alloc + finalizer)
grep -rn "adjust_external_memory" --include=*.rs crates | wc -l

# invariant 5 — today 1 (lib.rs); expect the pool builder + setpriority
grep -rn "rayon::ThreadPoolBuilder" --include=*.rs crates/basalt-napi/src | wc -l
grep -rn "setpriority" --include=*.rs crates/basalt-napi/src | wc -l

# allocator: expect a mimalloc dep, a #[global_allocator], and local_dynamic_tls
grep -c "mimalloc" crates/basalt-napi/Cargo.toml crates/basalt-napi/src/lib.rs
grep -c "local_dynamic_tls" crates/basalt-napi/Cargo.toml

# event queue bound (ours, not napi's): 64-slot channel + Blocking dispatch
grep -n "MAX_QUEUE\|ThreadsafeFunctionCallMode::Blocking" crates/basalt-napi/src/events.rs

# dlopen must succeed with no GLIBC_TUNABLES set (§8.7 item 1)
node -e "require('./target/debug/libbasalt.node'); console.log('dlopen ok')"

# tauri runtime absence — already conformant (0)
grep -c '^name = "tauri' Cargo.lock

# dead code — expect no matches (both deleted; `basalt-macros` is gone from the
# workspace and `single_instance` from the module tree)
grep -rn "#\[command\]" --include=*.rs crates | wc -l
grep -rn "single_instance::" --include=*.rs crates/basalt-napi/src | wc -l
```

### 8.7 Build constraints learned during conformance

1. **The addon must use `local_dynamic_tls` for mimalloc.** mimalloc compiles with
   `-ftls-model=initial-exec` by default, which makes a `dlopen`ed library demand its
   entire TLS image from glibc's static surplus (~1.6 KB). The measured image is
   1776 B, so `require()` failed with `ERR_DLOPEN_FAILED: cannot allocate memory in
   static TLS block` — with a *pre-existing* margin of only ~40 B, meaning the
   allocator change is what crossed the line and any future dependency could cross
   it again. Fixed by enabling `mimalloc/local_dynamic_tls` +
   `libmimalloc-sys/local_dynamic_tls`. Verification: `node -e "require('./target/{debug,release}/libbasalt.node')"`
   must succeed with no `GLIBC_TUNABLES` set.
2. **Deleting `crates/basalt-napi` had two live dependents.** `packages/theme/build.ts`
   emitted the generated Rust theme surfaces there (now `crates/basalt-napi/src/core/`),
   and `scripts/clear-cache.sh` parsed `tauri.conf.json` for the bundle id (now
   `apps/desktop/electron-builder.yml`'s `appId`).
3. **Benchmarks must wait on the producer's completion event, not on data shape.** The
   indexer emits `vault://indexing-complete`; the flat-tree snapshot mutates
   batch-by-batch, so "tree stopped growing" fires mid-index and makes search
   latency measure CPU contention instead of the index (observed p95 ≈ 880 ms vs
   9 ms). The cache also lives in `~/.cache/basalt/`, not the pre-napi
   `~/.cache/com.basalt.desktop/` — clearing the wrong directory silently
   produced "cold" runs that were warm. Both bugs are fixed in
   `scripts/bench/core-report.mjs`.
4. **`ThreadsafeFunction` cannot be bounded when received as an `#[napi]` parameter** —
   napi-rs's `FromNapiValue` hardcodes `max_queue_size = 0` (unlimited). Bounding
   therefore lives on our side: a 64-slot `sync_channel` plus a single dispatcher
   thread calling the TSFN in `Blocking` mode (`crates/basalt-napi/src/events.rs`).
