# ADR-0130: Desktop Runtime Migration: Tauri CEF / WebKitGTK -> Electron + Node-API (napi-rs)

> **Amended by [ADR-0153](../vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> the renderer↔core direct port moves from v4 to the clean v5 protocol with
> Rust-owned framing/errors and `(coreInstanceId, vaultEpoch)`. Electron +
> napi-rs process/packaging decisions stand.

- **Status:** Accepted (2026-10-31)
- **Current implementation:** Electron main + isolated `utilityProcess` core over N-API, with direct renderer↔core v5 `MessagePort` + host bridge (amended by ADR-0153), `extraResources` addon packaging, and `panic = "unwind"`. The body below is historical migration context; follow [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) §1/§8 for current process/transport/contract facts.
- **Deciders:** Basalt Core
- **Supersedes:** ADR-053 (WebKitGTK → Tauri 3-alpha + CEF migration; historical, file absent)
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
│ 3. ADR-0130 (Now) │ Electron +        │ ~280–350 MB PSS   │ ~650–820 MB PSS │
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
│                     Basalt Electron Architecture (ADR-0130)                 │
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
   Exposes `PlatformBridge` (`invoke<T>`, `listen<T>`). Automatically detects `window.basalt` (Electron) vs `__TAURI_INTERNALS__` (Tauri) vs Web fallback. Existing React features (`features/search`, `features/vault`, `packages/editor`) remain completely decoupled from the underlying desktop shell.

2. **The Unified Command Seam (`crates/basalt-napi`):**
   Eliminates the "whack-a-mole" registration anti-pattern. Rust exposes two primary functions:
   * `invoke(cmd: String, payload: Value) -> Result<Value>`: Routes all structured JSON/DTO commands.
   * `invoke_binary(cmd: String, payload: Value) -> Result<Buffer>`: Serves zero-copy binary buffers (`get_vault_tree`, `get_graph`).

3. **The Host Adapter Seam (`apps/electron/src/main/`):**
   Electron main process handles only OS-specific concerns:
   * Native dialogs (`dialog.showOpenDialog`)
   * Shell operations (`shell.openPath`, `shell.openExternal`)
   * App lifecycle (`app.requestSingleInstanceLock()`, quit flush barriers)
   * Window chrome (`menuBarVisible = false`, ANGLE flags)

---

## 4. Invariants and Safety Contracts

### Invariant 1: ASAR Native Extraction Prohibition
OS dynamic loaders (`dlopen`, `LoadLibraryExW`) cannot map libraries from within an uncompressed ASAR archive. Runtime extraction to `/tmp` causes TTI lag (100–250ms), antivirus dropper false-positives, and `noexec` permission crashes on enterprise Linux.
* **Contract:** All native `.node` binaries must be configured in `electron-builder` as `asarUnpack: ["**/*.node"]` and resolved from `app.asar.unpacked/`.

### Invariant 2: V8 Memory Accounting on External Buffers
Wrapping Rust memory directly via `napi_create_external_buffer` hides the memory size from V8 (the V8 object wrapper is only 48 bytes), preventing V8 from scheduling GC sweeps and leaking hundreds of megabytes in `mimalloc`.
* **Contract:** Every external buffer constructor must call `napi_adjust_external_memory(+bytes)` on allocation and `napi_adjust_external_memory(-bytes)` inside the finalizer callback.

### Invariant 3: Double-Ended `Arc<[u8]>` Buffer Lifetimes (Zero Use-After-Free)
If Rust invalidates or reallocates a cached graph snapshot while JavaScript is actively reading the buffer, raw pointer access causes a segfault.
* **Contract:** All zero-copy buffers shared with JS must be backed by `Arc<[u8]>`. Rust leaks a refcount via `Arc::into_raw(arc)` as the finalizer hint. The memory is deallocated back to `mimalloc` only when both Rust and V8 have dropped all references.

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

---

## 7. Phased Implementation Roadmap

* **Phase 1: Dual-Harness Foundation (Completed in worktree `Basalt-electron`):**
  - Scaffold `packages/platform` transport seam.
  - Compile `crates/basalt-napi` cdylib with `mimalloc` and core commands.
  - Scaffold `apps/electron` with ANGLE hardware acceleration flags.
  - Verify Node.js in-process execution and basic Electron boot.
* **Phase 2: Unified Dispatcher & UI Polish:**
  - Strip OS application menu (`Menu.setApplicationMenu(null)`).
  - Implement single `dispatch` and `dispatch_binary` RPC routers in `basalt-napi`.
  - Wire `get_graph` binary buffer endpoint to unlock 60 FPS WebGL graph.
* **Phase 3: Full Subsystem Parity & Verification:**
  - Route remaining visual views (Canvas, Drawing, Kanban, Calendar) through `basalt-napi`.
  - Run `scripts/bench/resource-report.ts` against the 25,000-note vault fixture to empirically verify the ~300 MB idle footprint and <20ms search latency.
* **Phase 4: Clean Cutover:**
  - Remove `apps/tauri/src-tauri` and obsolete runtime adapters.
  - Update root build scripts (`bun run dev`, `bun run build`).
