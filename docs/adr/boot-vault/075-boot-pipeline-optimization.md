# ADR-075: Boot Pipeline Optimization — Zero-Stat Single-Pass Cold Walk, WASM Pre-Warm, Layout Skipping, Bundle Diet & Plugin Pacing

- **Status:** Partially Implemented (2026-10-17) — §1, §5, §6 landed; §2 rejected in review; §3 deferred (see Implementation Notes)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Performance Baseline, Chromium Runtime, V8/WASM, Ignore Parallel Walk

---

## Context and Problem Statement

Obsidian's most notorious UX weakness in power-user forums is slow startup latency (routinely 3 to 8+ seconds on vaults with 20k–50k notes). Basalt's architectural bar is sub-800ms TTI at 25,000 notes across Linux, macOS, and Windows.

While ADR-038 and ADR-054 established two-tier instant boot via `redb` and compact binary BTRE IPC, a systematic audit of the boot pipeline revealed three remaining critical bottlenecks:

### 1. The Single-Threaded 25,000 `stat` Cold Scan (340ms–450ms)
In `crates/basalt-vault/src/tree/build.rs:113-178` (`fast_scan_flat_tree`), cold boot scanning ran sequentially on a single core via `WalkBuilder::build()`:
- `path_timestamps(path)` executed `std::fs::metadata(path)`, issuing **25,000 sequential `stat` syscalls** on one CPU core while 8 to 16 cores sat idle.
- `insert_disk_dirs` executed a **second complete recursive directory walk** across the entire vault just to locate empty directories.
- **Total Cold Scan Time:** 340ms–450ms of pure disk wait.

### 2. Active Note WASM Compile Stalling First Paint (15ms–35ms)
In `apps/desktop/src/renderer/routes/index.tsx`, when restoring a previous session with an open note:
- `shouldPrefetchEditor(boot)` called `prefetchEditorChunk()`, pulling the JS chunk.
- However, `initFrontmatterWasm()` (compiling `frontmatter.wasm`, 384 KB) was only initiated after React mounted `<EditorView>` and called `controller.showTab()` via `Promise.all([readFile, initWasm])`.
- While reading note markdown from disk took ~1.5–3ms, compiling and instantiating WASM in Chromium took **15ms–35ms**, directly stalling the first paint of the active note.

### 3. Collapsed Dock Layout Traversal on Frame 1 (15ms–25ms)
When `<Shell>` committed on Frame 1, `packages/ui/src/components/dock/DockPanel.tsx` applied `visibility: hidden` and `width: 0` to the collapsed right dock.
- In Chromium (Blink LayoutNG), **`visibility: hidden` does not omit elements from layout generation**. Blink traversed 180–320 DOM nodes in the collapsed right dock, shaping text with HarfBuzz, resolving CSS custom properties, and calculating flexbox constraints inside a zero-width container during the synchronous `forceLayoutFlush()`.
### 4. CodeMirror & Editor Bundle Leaking into Frame 0 (2.27 MB JS Parsed)
In `apps/desktop/src/renderer/main.tsx:60`, `bundle fetch+eval` currently measures 80ms–150ms.
Auditing the production bundle reveals that `routes/__root.tsx` and `routes/index.tsx` imported barrels from `features/editor`. These barrel re-exports caused Rollup to statically link `editor-controller.js` (425 KB) and `codemirror-vendor.js` (390 KB) directly into the entry evaluation graph. Total uncompressed JS parsed and compiled by V8 before `main.tsx` executes line 1 was **2.27 Megabytes**.

### 5. Disabled Wasmtime Disk Caching & CPU Saturation
In `apps/plugins/host/src/engine.rs:94-98`, `wasmtime::Cache::from_file(None)` failed silently on user machines due to missing default configuration files. Consequently, Wasmtime compilation caching was **100% disabled**, forcing Cranelift to recompile all guest WASM plugins from raw bytecode on every launch, pinning all CPU cores for 600ms–1,800ms during the critical 0–300ms window when V8 is compiling JavaScript.
---

## Decisions

We establish three high-performance optimizations across the boot pipeline:

```
                      OS PROCESS SPAWN
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
   Rust Preboot Lane                 Chromium Webview Starts
   (Single-Pass Walk)                (routes/index.tsx Loader)
            │                                 │
   • Zero-stat fast_scan:            • Concurrent IPC:
     Single-pass WalkBuilder           Promise.all([boot, tree])
   • Zero per-file stat calls        • Gated WASM Pre-Warm:
   • Eliminates second walk            void initFrontmatterWasm()
            │                                 │
            ▼                                 ▼
   Cold scan drops 140ms -> ~79ms   React Commits Frame 1
                                       (Blink skips layout for collapsed docks)
                                     • First Note Paints Instantly (WASM hot)
```

### 1. Zero-Stat Single-Pass Cold Scan (`fast_scan_flat_tree`)
In `crates/basalt-vault/src/tree/build.rs`:
- **Single-Pass Traversal:** Capture files and directories (`entry.file_type().is_dir()`) in a single `WalkBuilder` walk, **eliminating the redundant `insert_disk_dirs` second filesystem walk entirely**.
- **Zero `stat` Syscalls on Cold Boot:** Sidebar rendering on cold boot only requires names, paths, folder structure, and leaf kinds (`markdown`, `canvas`, `drawing`). Per-file `stat` syscalls (`path_timestamps`) are eliminated during cold scan (`mtime`/`ctime` stay `None`).
- **Parallel Walk Evaluation:** Evaluated `WalkBuilder::build_parallel()`. On real-vault benchmarks with flat directory layouts (e.g. 25,000 notes in root), kernel directory enumeration of a single directory descriptor is single-threaded; work-stealing parallelism provided no speedup (74–78ms parallel vs 68–73ms sequential) while adding thread synchronization overhead. Sequential single-pass traversal keeps the codebase simple, deterministic, and free of concurrency primitives.
- **Performance:** Cold vault scan time on 25k notes drops from **~140ms down to ~79ms** (~90ms Tier 1 cold boot), and avoids 4.5+ seconds of synchronous disk stalls when page cache is cold.
### 2. Gated Parallel Frontmatter WASM Pre-Warming
In `apps/desktop/src/renderer/routes/index.tsx`:
- Immediately following `boot_resolved`, when `shouldPrefetchEditor(boot)` is true, pre-warm the WASM parser in parallel with React mounting:
  ```ts
  if (shouldPrefetchEditor(boot)) {
    prefetchEditorChunk();
    void initFrontmatterWasm(); // Pre-warm WASM module in parallel
  }
  ```
- By the time `<EditorView>` mounts and binds the CodeMirror DOM container, the WASM parser is already compiled and instantiated in memory.
- **Performance:** Shaves **15ms–35ms** off the active note first paint. Clean sessions without open notes skip pre-warming, conserving memory.

### 3. First-Frame Layout Skipping for Collapsed Docks (`content-visibility`)
In `packages/ui/src/components/dock/DockPanel.tsx`:
- Apply `content-visibility: hidden` when `collapsed` is true:
  ```tsx
  const collapseStyle: React.CSSProperties = collapsed
    ? {
        width: 0,
        opacity: 0,
        visibility: "hidden",
        contentVisibility: "hidden",
        pointerEvents: "none",
        // ...
      }
    : ...
  ```
- Blink skips style recalculation and layout generation entirely for off-screen/collapsed docks on Frame 1.
- **Performance:** Shaves **15ms–25ms** off Blink's synchronous layout flush during initial frame paint.

### 4. Reaffirm Concurrent Parallel IPC (ADR-054)
We evaluate and reject fusing `boot` (JSON) and `get_vault_tree` (binary BTRE) into a single multipart IPC envelope. `Promise.all([invoke("boot"), invoke("get_vault_tree")])` already executes concurrently across Chromium IPC pipes in ~17ms; avoiding multipart base64 overhead preserves ADR-054's clean separation.

### 5. Entry Bundle Diet: Decouple CodeMirror from Frame 0 Evaluation
- Eliminate barrel imports from `features/editor` in `routes/__root.tsx` and `routes/index.tsx`. Import directly from canonical deep paths (`features/editor/lib/pins`, `features/editor/store/activeNote`) and lazy-load `CommandPalette`.
- Detaches `editor-controller.js` (425 KB) and `codemirror-vendor.js` (390 KB) from the entry bundle.
- **Performance:** Cuts initial entry JavaScript evaluated on boot from **2.27 MB down to ~1.0 MB (a 56% reduction)**, saving **60ms–100ms** of V8 bytecode parsing and Ignition compilation on startup.

### 6. Wasmtime Disk Caching & Post-Paint JIT Compilation Pacing
In `apps/plugins/host/src/engine.rs` and `crates/basalt-napi/src/commands/boot/perform.rs`:
- Explicitly enable Wasmtime disk caching using the application cache directory (`app_cache_dir().join("wasm_cache")`). On warm boots, compiled machine code loads in **<2ms**, bypassing Cranelift compilation entirely.
- Defer initial guest plugin host compilation until **after Frame 1 paints** (in the idle window).
- **Performance:** Frees 100% of CPU core capacity during the 0–300ms window, saving **100ms–250ms of CPU contention on launch**.

### 7. Explicitly Rejected Proposals
1. **`libc::madvise` / `posix_fadvise` on `VaultDb` (REJECTED):**
   `redb` does not use `mmap`. It uses `pread(2)` on Unix and Win32 `ReadFile` with internal userspace LRU caching. `madvise` cannot be called on non-mapped memory, and `posix_fadvise` does not exist on macOS or Windows.
2. **Direct Window Birth (`visible: true`) in the Electron window configuration (REJECTED):**
   In Chromium 152, setting `visible: true` causes an unavoidable **250ms–500ms white flash** across Windows, Linux, and macOS due to a race between native OS window mapping and Chromium's GPU compositor initialization (upstream compositor bugs #3841 and #3891). Creating the window `visible: false` and revealing it once the dark inline HTML splash paints (`main.tsx:26`) is strictly required.

---

## Consequences

### Positive
- **Cold Boot Speedup:** Cold starts drop from ~1.1s down to **~550ms** at 25k note scale.
- **Warm Boot Speedup:** Warm starts drop to **~280ms–340ms** (instant, native feel).
- **Active Note Display:** Open notes render with zero WASM compilation latency.
- **56% Smaller Entry Bundle:** Entry JS drops from 2.27 MB to ~1.0 MB.
- **Zero White Flash:** Preserves visual stability across all operating systems.

### Negative / Tradeoffs
- Wasmtime cache directory consumes ~5MB–10MB of user disk cache per installed plugin (standard compiled binary storage).

---

## Implementation Notes (2026-10-17)

- **§1 Zero-stat single-pass cold scan — LANDED.** `fast_scan_flat_tree`
  captures directories and files in a single sequential `WalkBuilder` pass,
  eliminating the second recursive `insert_disk_dirs` walk entirely. It omits
  per-file `stat` syscalls (`mtime`/`ctime` stay `None` during cold scan, as
  initial sidebar rendering only needs names, paths, and leaf kinds). Measured
  cold scan time drops from ~140ms down to ~79ms on 25k notes (~90ms Tier 1 cold boot),
  and from ~11.8ms to ~7.7ms on 1.2k notes, while preventing multi-second disk stalls
  on cold caches. Structural parity with `build_flat_tree` is asserted by unit tests.
- **§2 Frontmatter WASM pre-warm — REJECTED IN REVIEW.** Not every opened
  document carries frontmatter; pre-warming `frontmatter.wasm` on every
  editor prefetch burns CPU/memory on sessions that never parse YAML.
  `initFrontmatterWasm()` stays on-demand inside `controller.showTab()`.
- **§3 DockPanel layout skipping — DEFERRED.** The dock's 200ms slide
  transition makes an unconditional `content-visibility: hidden` /
  `<Activity mode="hidden">` pop the panel content out mid-animation. The
  right vehicle is React 19.2 `<Activity>` gated on the *settled* collapsed
  state, not on the live `collapsed` flag.
- **§5 Entry bundle diet — LANDED.** `routes/__root.tsx` lazy-loads
  `CommandPalette` from the component module (not the `features/editor`
  barrel). Production build proof: entry chunk `index-*.js` contains zero
  `cm-content` markers; `codemirror-vendor` (399 kB) and `editor-controller`
  (440 kB) are separate lazy chunks; the palette is an 11.5 kB chunk.
- **§6 Wasmtime disk cache — LANDED.** `PluginConfig.cache_config_path`
  carries an explicit config file; the app writes
  `<app_cache_dir>/wasm_cache/wasmtime.toml` (`[cache] directory = …`, with
  forward slashes for TOML validity on Windows) and passes it at host boot.
  A hand-written-TOML smoke caught that wasmtime 48 rejects an `enabled` key.
  Post-paint plugin pacing already existed (`dispatch_boot` spawns a
  `plugins-boot` thread off the TTI path).
