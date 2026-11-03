# Electron + napi-rs Architecture Audit — Basalt vs. World-Class Electron Apps

- **Date:** 2026-11-02
- **Scope:** `apps/desktop/`, `crates/basalt-napi/`, `packages/platform/` at commit `55231488` (branch `feat/electron-napi`)
- **Status:** Audit (narrative). Authoritative per-item status lives in [ADR-091 §8](../adr/foundations/091-desktop-runtime-migration-electron-napi.md#8-conformance-status-verified-2026-11-02).
- **Update 2026-11-02 (same day, post-audit pass):** **§5 (allocator)** and **§3 (event bus, incl. the bounded-queue Invariant 4)** are implemented and verified, plus ADR Invariant 5 (isolated Rayon pool) which was not an audit finding. Still open: **§1 (utilityProcess)**, **§2 (typed RPC)**, and the copy-count items in **§4 (binary path)**. Per-item status: ADR-091 §8. The findings below are kept as the original reasoning.
- **Related:** [ADR-091](../adr/foundations/091-desktop-runtime-migration-electron-napi.md) (desktop runtime decision), ADR-091 Invariants 2–4

---

## 0. How to read this document

Each finding has the same five sections, in this order:

| Section | Purpose |
|---|---|
| **Theory** | The first-principles reason the pattern exists. Read this if you want to understand *why*, not just *what*. |
| **Current** | What Basalt actually does today, with exact `file:line` references. |
| **Why it's bad** | The concrete consequence: latency, memory, crash class, or correctness bug. |
| **Fix** | The specific change, modelled on how a world-class app solves it. |
| **Probe** | The behavioral test that proves the fix landed. AGENTS.md forbids declaring anything fixed on compilation alone. |

### Verified corrections since the previous audit pass

The codebase moved between audit passes. Two claims from the earlier review are now **stale** and are corrected here:

| Earlier claim | Current reality |
|---|---|
| `route_invoke_binary` is an unimplemented stub | Implemented for `get_graph` and `get_vault_tree` — `crates/basalt-napi/src/commands/router.rs:481` |
| `Emitter::emit` is a silent no-op | Wired through `ThreadsafeFunction` → `webContents.send` — `crates/basalt-napi/src/host_compat.rs:66-100`, `apps/desktop/src/main/index.ts:104` |

Everything below was re-verified against the current working tree.

### Severity ranking

| # | Finding | Severity | Effort |
|---|---|---|---|
| 3 | Event bus is split-brain — **all frontend subscriptions are dead** | Critical (silent) | ~1 h |
| 5 | `mimalloc` promised by ADR-091 is not linked; `trim_memory()` has no caller | High (memory headline metric) | ~1 h |
| 4 | Binary snapshots copied 3×; V8 blind to native memory | High (hot path, main-thread memcpy) | ~0.5 d |
| 2 | 460-line stringly-typed RPC router, no typed contract | Medium (velocity + correctness) | 1–2 d |
| 1 | Native core loaded in Electron **main**, not a `utilityProcess` | High (resilience), largest surface | 3–5 d |

**Recommended order: 3 → 5 → 4 → 2 → 1.** Rationale in §7.

---

## 1. Process topology — the native core lives in the wrong process

> **Status: fixed 2026-11-02** — the addon runs in a `utilityProcess`
> (`apps/desktop/src/main/coreHost.ts`, `apps/desktop/src/core/index.ts`) and
> main brokers a `MessageChannelMain` to the renderer. The "Current" section
> below records the pre-fix state.

### Theory

Electron is Chromium with Node.js bolted onto the browser process. Two process roles matter here:

- **Main (browser) process** — owns the OS window message pump, native menus, drag hit-testing, the compositor handshake, and a *single-threaded* Node.js event loop. Every millisecond spent here is a millisecond the window is not answering the OS.
- **Renderer process** — owns V8, the DOM, and the paint pipeline. Isolated by design; a renderer crash is recoverable.

A blocked main loop is not a slow frame; it is a **frozen window** — no resize, no drag, no menu, no repaint. That asymmetry is why every mature Electron app enforces one architectural rule:

> **The main process owns lifecycle, never compute.**

How the reference apps enforce it:

| App | Mechanism | Effect |
|---|---|---|
| **VS Code** | `utilityProcess.fork()` for extension host, PTY host, file watcher, and shared process (`src/vs/platform/utilityProcess/electron-main/utilityProcess.ts`) | Main process stays ~40 MB and does no domain work |
| **1Password 8** | Rust `1password-core` runs behind a process boundary (named pipes / local sockets), not inside the Electron main loop | Core crash ≠ app death |
| **Obsidian** | Lightweight Node main process; all heavy compute is inside the renderer's single V8 (its known weakness) | Simple, but no isolation either way |

Basalt chose the 1Password *languages* (Rust + Node-API) but not the 1Password *boundary*.

### Current

`apps/desktop/src/main/rpc/nativeBridge.ts:34` loads the addon inside the Electron main process:

```ts
for (const candidate of candidates) {
  if (fs.existsSync(candidate)) {
    return require(candidate) as BasaltNativeAddon;   // ← in-main-process
  }
}
```

`grep -rn "utilityProcess" apps/desktop/src` → **no matches**. The process topology today:

```mermaid
flowchart LR
  subgraph Main["Electron Main process"]
    W["OS window events<br/>message pump"] --- L["Node libuv loop"]
    L --- N["libbasalt.node<br/>Tokio runtime<br/>Rayon pool<br/>watcher threads<br/>Tantivy segments<br/>13 static crates"]
  end
  R["Renderer<br/>React 19 + CM6 + WebGL2"] -- "ipcRenderer.invoke('basalt:rpc')" --> Main
  Main -- "webContents.send" --> R
```

### Why it's bad

Three separate failure classes; they should be reasoned about independently.

**1. Main-thread latency (the pump).**
`#[napi] async fn invoke` (with the `tokio_rt` feature) runs the *future* on a Tokio worker, so disk I/O is not literally on the pump. But two things are synchronous on the main thread:

- **Argument and result marshalling.** napi-rs converts JS arguments to `serde_json::Value` before the future starts, and converts the result back to a V8 value after it resolves — both on the JS thread. Cost is proportional to payload size. A 25k-note tree or graph snapshot marshals megabytes on the pump.
- **Host commands and config reads.** `apps/desktop/src/main/index.ts:45` `getActiveVaultRoot()` does a **synchronous `fs.readFileSync` of `config.json`** and is called from `setupAssetProtocol(getActiveVaultRoot)` (`:97`) — i.e. potentially on every `asset://` request that needs a relative path.

**2. Crash blast radius equals "everything".**

`Cargo.toml:26-35` correctly sets `panic = "unwind"` (with a comment explaining that `abort` would SIGABRT the whole app), and `router.rs:9` wraps dispatch in `AssertUnwindSafe` — so a panicking *handler* rejects one promise. That covers only the route path. It does not cover:

- **Background threads.** `core/watcher.rs:53` and `:316` spawn raw `std::thread::spawn` loops. A panic there kills that thread **silently** — the file watcher stops for the rest of the session, no error, no UI signal.
- **`spawn_blocking` / Rayon workers.** A panic becomes a join error that is discarded or logged; work disappears.
- **`SIGSEGV`.** Any memory-safety bug in `unsafe` code, native image decoding, the graph engine, or the wasmtime plugin host takes down the entire application — including unsaved editor buffers. There is no supervisor to restart it.

In a `utilityProcess`, the same `SIGSEGV` is a `child-process-gone` event on main: log, respawn, rehydrate. That is the difference between "lost your work" and "1-second hiccup".

**3. Boot cost on the critical path.**

`dlopen` of a cdylib statically linking 13 domain crates + Tokio runtime initialization happen before the first window paints. They compete directly with the `<800 ms TTI` target in ADR-091.

### Fix

Move the addon behind `utilityProcess` and connect the renderer to it **directly** with `MessagePortMain`, so renderer ↔ core traffic never traverses main:

```mermaid
flowchart LR
  M["Main<br/>window, menus, dialogs<br/>~40 MB, zero compute"] -- "utilityProcess.fork()" --> U
  subgraph U["utilityProcess: Basalt core"]
    A["libbasalt.node"]
  end
  R["Renderer"] <-- "MessageChannelMain<br/>(direct, no main hop)" --> U
  M -. "child-process-gone → respawn" .-> U
```

Concretely:

1. `app.whenReady()` → `utilityProcess.fork(coreEntry)`; the child requires `libbasalt.node` and nothing else.
2. `new MessageChannelMain()`; transfer port 1 to the renderer via `webContents.postMessage`, port 2 to the child via `child.postMessage`.
3. Keep **host** commands in main (`dialog`, `shell`, `clipboard`, window chrome). Redirect all domain commands to the port.
4. `app.on('child-process-gone')` → respawn, re-open the last vault, rehydrate tabs from `config.json`. Converts a fatal crash into a recovery.
5. Delete `getActiveVaultRoot()`'s sync read — the core already knows the active vault; publish it in the boot payload or as a state event.

**What stays in main:** window creation, single-instance lock, native dialogs, `protocol.handle('asset')`, crash reporting, auto-update. Exactly the list in ADR-091 §3.1 item 3 — the ADR already draws the right line; the code just hasn't crossed it.

**Note on ordering:** do this *after* findings 3/4/5. Moving a broken event bus and a triple-copying binary path onto a new process boundary just re-ports the bugs.

### Probe

1. Open the 25k vault; start a full reindex; hold a window resize drag for 3 s. Record main-thread long tasks (`webContents.on('console-message')` → `PerformanceObserver` longtask in main is not available; instead use `--trace-gpu` / DevTools performance on the *renderer* and check main-process CPU via `process.cpuUsage()` sampled every 100 ms). Expect no single sample > 16 ms of main-thread work attributable to Rust marshalling.
2. `kill -SEGV <utilityProcess pid>`. Assert: window survives, core respawns, vault rehydrates, no tab loss.

---

## 2. RPC contract — a 460-line stringly-typed `match`

> **Status: fixed 2026-11-02 (steps 1–2)** — the string router is gone:
> `crates/basalt-napi/src/ipc/manifest.rs` is the endpoint table, `handlers.rs`
> holds one function per endpoint, typed args use `deny_unknown_fields` +
> camelCase, `ts-rs` emits the TS shapes, and `scripts/gen-ipc.mjs` emits the
> endpoint union checked by `bun run lint`. Method ids are assigned but not yet
> on the wire.

### Theory

A boundary between two memory models must be defined by **data contracts**, and every crossing costs four things: serialize, allocate intermediate representation, deserialize, validate.

A typed contract does two things a stringly-typed one cannot:

1. It moves validation to **compile time** (wrong field name, wrong type = build error, not a rejected promise at 2 a.m.).
2. It lets code generation produce the client stub, so the TS side stops being `unknown` and starts being the actual wire shape.

This is the reason 1Password generates TS/Swift/Kotlin types from Rust structs (`typeshare`), and the reason VS Code's IPC layer is typed channels with `VSBuffer` payloads rather than `send(channel, anyObject)`.

### Current

`crates/basalt-napi/src/commands/router.rs` is 460 lines whose shape is:

```rust
pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    let panic_boundary = std::panic::AssertUnwindSafe(async move {
        match cmd_string.as_str() {
            "create_new_vault" => {
                let parent = payload.get("parentPath")
                    .or_else(|| payload.get("parent_path"))
                    .and_then(|v| v.as_str()).unwrap_or("");
                let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
                // …
                Ok(serde_json::to_value(res)?)
            }
            // … ~120 more arms, each with the same .get(...).or_else(...) probing
            _ => Err(napi::Error::from_reason(format!("Unknown command: {}", cmd))),
        }
    });
    panic_boundary.await
}
```

Crossings per call today:

```
JS object ──▶ serde_json::Value (heap node per field)
          ──▶ per-field .get() probing (allocates String per name)
          ──▶ typed params
          ──▶ business logic
          ──▶ serde_json::to_value (heap tree again)
          ──▶ V8 object
```

The dual camelCase/snake_case probe exists **only** because there is no single source of truth for the wire shape. It has already leaked into aliases: `"open_vault" | "set_vault"`, `"open_note" | "read_file"`, `"save_note" | "write_file"`, `"rename_path" | "rename_file"`, `"delete_file"` vs `"delete_paths"`.

### Why it's bad

- **No compile-time contract.** Rename a Rust field and nothing breaks until runtime. The napi-rs-generated `.d.ts` for this addon says `invoke(command: string, payload: Value): Promise<Value>` — so the whole TS surface is `unknown`, and every feature re-declares its own local interface. Divergence is invisible until it is a bug report.
- **Allocation per field.** `serde_json::Value` is `enum + String + Map`; a tree-shaped payload allocates thousands of nodes, then drops them. For calls fired during scroll (`get_backlinks`, `autocomplete_links`, `get_tag_counts`) this is pure GC churn on the hot path.
- **Unknown-command failures are runtime-only.** `_ => Err("Unknown command: …")` means a typo is a rejected promise in production.
- **The router is a chokepoint nobody can scan.** 460 lines of `match` means every new command edits one giant file — and the alias drift above proves review can't reliably catch the divergence.

### Fix

**Step 1 — keep the string router, delete the probing (≈1 day, highest value).**

One `#[derive(Deserialize)]` struct per command family, one canonical serde naming convention, one parse:

```rust
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OpenNoteArgs { path: String }

// in the arm:
let OpenNoteArgs { path } = serde_json::from_value(payload)?;
```

That gives: a single typed pass instead of N probes, compiler-checked field names, `deny_unknown_fields` turning typos into errors, and one canonical casing (then sweep call sites and delete the snake_case fallbacks).

**Step 2 — generate the client types (≈1 day).**

Use `typeshare` (Rust → TS/Swift/Kotlin, what 1Password uses) or `ts-rs` over the same structs, emitting into `packages/platform`. Then `invoke` becomes generic over a generated command map:

```ts
invoke("open_note", { path })   // wrong key or wrong type = TS error
```

**Step 3 (later, coupled to finding 1) — binary envelopes.** For high-frequency calls, replace `serde_json::Value` with a compact binary envelope (`postcard`/`rmp-serde`) produced in Rust and parsed once on the JS side, following VS Code's `VSBuffer` approach.

**Design constraint from AGENTS.md:** do not introduce a second dispatch system. Either the string router stays authoritative and types are generated *for* it, or it is replaced wholesale. No shadow router.

### Probe

Add a test that asserts the dispatch table and the generated TS command map are the same set (compare a `const COMMANDS: &[&str]` against the generated union). Today that test cannot even be written; after this change it fails on any typo or drift.

---

## 3. Event bus — split-brain: two transports, neither subscribed

> **Status: fixed 2026-11-02** (real preload subscription, bounded transport).
> The "Current" section below records the pre-fix state and is kept as the
> reasoning, not as a description of the tree.

> **This is the most severe finding and it is silent.**

### Theory

A push channel is correct only if three properties hold end-to-end:

1. **Shared addressing** — producer and consumer agree on the channel identity.
2. **Backpressure** — the queue is bounded, so a stalled consumer cannot grow memory without limit.
3. **Delivery semantics** — at-least-once, with coalescing at the source.

Tauri supplied all three implicitly: `emit()` → per-window IPC → handler registered by `plugin:event|listen`, with the callback identified by an id from `transformCallback` and delivered at `__TAURI_INTERNALS__.invoke('plugin:event|callback', …)`.

Replacing Tauri means replacing **all three**, not just the producer side. The port kept the producer and dropped the consumer.

### Current

**Producer (works):**
`crates/basalt-napi/src/host_compat.rs:66-100` registers a `ThreadsafeFunction<String>`; `emit_event()` serializes `{ event, payload }` to a JSON string and calls it non-blocking. `apps/desktop/src/main/index.ts:104` forwards it:

```ts
nativeBridge.setEventEmitter((event, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(event, payload);
  }
});
```

**Consumer (dead):**
`apps/desktop/src/renderer/shared/events/AppEventBridge.ts:2` imports `listen` from `@tauri-apps/api/event`. That library does (`node_modules/@tauri-apps/api/event.js:139`):

```js
return invoke('plugin:event|listen', {
  event, target, handler: transformCallback(handler)
})
```

That reaches `apps/desktop/src/main/rpc/hostAdapter.ts:92`:

```ts
// Tauri Event Compatibility
case 'plugin:event|listen':
  return 1;        // ← returns a fabricated listener id, registers nothing
case 'plugin:event|unlisten':
  return;
```

And `apps/desktop/src/preload/index.ts:38` `transformCallback` stores the handler in a local `callbacks` Map that **nothing ever reads**.

```mermaid
sequenceDiagram
  participant R as Rust (watcher / indexer)
  participant M as Electron Main
  participant P as Preload
  participant F as AppEventBridge
  R->>M: ThreadsafeFunction("vault://batch-file-changed")
  M->>M: webContents.send("vault://batch-file-changed")
  Note over M,F: no ipcRenderer.on was ever registered → event dropped
  F->>P: invoke('plugin:event|listen', {handler: id})
  P->>M: ipcRenderer.invoke('basalt:rpc')
  M-->>F: 1  (subscription silently discarded)
```

**Blast radius (all verified live):**

| Consumer | Event |
|---|---|
| `AppEventBridge.ts:54` | `app://instance-focus` |
| `AppEventBridge.ts:61` | `vault::stage` (boot stages) |
| `AppEventBridge.ts:69` | `app://request-close` |
| `AppEventBridge.ts:76` | `vault://batch-file-changed` (external edits) |
| `AppEventBridge.ts:85` | `vault://indexing-progress` |
| `AppEventBridge.ts:92` | `vault://indexing-complete` |
| `AppEventBridge.ts:100` | `app://accelerator` |
| `usePluginBridge.tsx:271-334` | 7 plugin registry/notice events |

`grep` confirms **zero** consumers of `packages/platform`'s `listen()` — the one API that *is* correctly wired to `ipcRenderer.on` via `window.basalt.listen`.

### Why it's bad

Every push-driven subsystem fails closed and silently:

- **Vault tree goes stale** when notes change outside the app (git checkout, external editor, Obsidian Sync, iCloud). Rust detects the change, parses it, updates Tantivy, commits to VaultDb — and the UI never hears about it.
- **Indexing progress never advances**, so any progress UI hangs at its initial value while work completes.
- **Boot-stage gating** never fires on the completion edge.
- **Plugin contributions never register** (commands, views, leaves, ribbon, status bar, modals, prompts) — the entire plugin UI surface is dark.
- No error, no console warning. The user experiences it as "the app is broken but the logs are clean," which is the most expensive class of bug to diagnose later.

Secondary defects in the same seam (fix in the same pass, they are cheaper together):

- **Unbounded queue.** `ThreadsafeFunction::call(..., NonBlocking)` with napi-rs's default `max_queue_size: 0` means *unlimited*. ADR-091 Invariant 4 specifies 64. Bursts are already coalesced upstream (100 ms debounce and 400 ms max batch latency in `crates/basalt-vault/src/watcher.rs:14,98`), but a stalled renderer still grows the queue without bound.
- **Triple encoding per event.** typed → `serde_json::to_value` → `to_string` (Rust allocation) → `JSON.parse` on main → structured clone to renderer. The envelope should be a `Value`, not a pre-serialized `String`.

### Fix

**Choose one transport and delete the other** (AGENTS.md: no shadow implementations).

**Option A — minimal correct fix, keeps the Tauri API (recommended if the Tauri shim is staying):**

In `preload/index.ts`, make `transformCallback`'s map real, and implement the two host commands:

```ts
// preload
const callbacks = new Map<number, (payload: unknown) => void>();
const channels = new Map<string, number>();   // event name → callbackId

contextBridge.exposeInMainWorld('__TAURI_INTERNALS__', {
  transformCallback: (cb) => { const id = ++callbackId; callbacks.set(id, cb); return id; },
  registerEvent: (event: string, id: number) => {
    const sub = (_e: unknown, payload: unknown) => callbacks.get(id)?.({ event, id, payload });
    ipcRenderer.on(event, sub);
    channels.set(event, id);
    return () => ipcRenderer.removeListener(event, sub);
  },
  // …
});
```

`plugin:event|listen` then returns the real id and performs the registration; `plugin:event|unlisten` removes it. The Tauri envelope shape (`{ event, id, payload }`) must be preserved — every handler reads `event.payload`.

**Option B — clean cutover (ADR-091 Phase 4):**

Make `packages/platform` the only event seam: switch `AppEventBridge` and `usePluginBridge` to `platform.listen`, delete the `__TAURI_INTERNALS__` event shim and the `@tauri-apps/api/event` dependency outright. This is the correct end state — the Tauri shim is permanent adapter tax on every future change — but it touches more call sites.

Either way:

- Set `max_queue_size: 64` on the `ThreadsafeFunction` (ADR-091 Invariant 4).
- Pass `serde_json::Value` envelopes instead of `String` to save one encode/decode round trip.

### Probe

With the app focused, `touch notes/foo.md` from a terminal:

```bash
touch "$VAULT/foo.md" && sleep 0.3
```

Assert (inside the renderer console): the file-tree row re-renders within ~150 ms, and a counter incremented by `AppEventBridge` on `vault://batch-file-changed` advances. Also assert plugin registry events arrive on a cold boot. **Today all of these fail**; after the fix they must pass. This is the cheapest high-value regression test in the app — add it permanently.

---

## 4. Binary path — the copies nobody counted

> **Status: partial 2026-11-02** — caches are `Arc<[u8]>`, the main-process
> slice is gone, and snapshots ride a port to the renderer. Electron's V8
> memory cage still forces one Rust→V8 copy; the unavoidable floor is that copy
> plus one IPC copy.
>
> Implementation accounting with current line references:
> [`docs/electron-data-plane-plan.md` §1.2](../electron-data-plane-plan.md).

### Theory

"Zero-copy" holds only until the next process boundary. Chromium's structured clone **always** copies `ArrayBuffer`/`Buffer` between processes unless you use shared memory. So the achievable optimum for a snapshot is

$$N_{\text{copies}} \;=\; \underbrace{0}_{\text{Rust}\to\text{V8 (external buffer)}} \;+\; \underbrace{0}_{\text{JS re-pack}} \;+\; \underbrace{1}_{\text{IPC}}$$

Every extra JS-side `slice()` / `Buffer.from()` raises that count, and each copy is both a memcpy and a V8 heap allocation that pressures GC.

Separately: V8 must be **told** about native memory it does not own (`napi_adjust_external_memory`), or it under-triggers collection — because the JS wrapper for an external buffer is only ~48 bytes, so V8 sees a tiny object rather than a multi-megabyte allocation.

### Current

**Good part:** `Buffer::from(Vec<u8>)` in napi-rs 2.16.17 is genuinely zero-copy — it `mem::forget`s the `Vec` and uses `napi_create_external_buffer` (falling back to `napi_create_buffer_copy` only when the runtime forbids external buffers). Verified in `~/.cargo/registry/src/*/napi-2.16.17/src/bindgen_runtime/js_values/buffer.rs:196`.

**Three defects:**

1. **Cache-hit clone.** `crates/basalt-napi/src/core/session.rs:145` returns `bytes.clone()` — a full `Vec<u8>` memcpy of the cached tree snapshot on **every** `get_vault_tree` call. Same for the graph snapshot cache (`session.rs:114`, `commands/vault/graph.rs:54`). The cache saves the *rebuild*, but not the *copy*.
2. **Main-thread `slice()`.** `apps/desktop/src/main/rpc/index.ts:27`:
   ```ts
   return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
   ```
   `ArrayBuffer.prototype.slice` allocates a new ArrayBuffer and memcpys the entire snapshot — on the main thread, per call.
3. **GC blindness.** `grep -rn adjust_external_memory` over the workspace → **0 hits**. ADR-091 Invariant 2 is unimplemented.

Net for a 25k-node snapshot:

| Stage | Copies |
|---|---|
| Rust cache → `Vec<u8>` clone (`session.rs:145`) | 1 (memcpy, Rust) |
| `Vec<u8>` → V8 external buffer (`Buffer::from`) | 0 ✅ |
| `raw.buffer.slice(...)` on main (`rpc/index.ts:27`) | 1 (memcpy, main thread) |
| structured clone main → renderer | 1 (memcpy, IPC) |
| **Total** | **3** |

### Why it's bad

Graph and tree snapshots are the hottest large payloads in the app — fetched on vault switch, on every tree revision bump, and on graph open. At 25k notes these are multi-megabyte. Consequences:

- **3× bandwidth and 3× transient peak RSS** on every fetch.
- **A main-thread memcpy inside the window pump** — the same failure mode as finding 1, triggered by ordinary navigation.
- **GC blindness:** the Rust allocation stays mapped until a finalizer eventually runs, because V8 doesn't know it's holding gigabytes.

### Fix

1. **Cache as shared, not cloned.** Store snapshots as `Arc<[u8]>`; hand V8 an external buffer over the `Arc` — leak a refcount with `Arc::into_raw` and release it in the napi finalizer. This is exactly ADR-091 Invariant 3, and it simultaneously removes the per-call clone *and* the use-after-free hazard if Rust republishes a snapshot while JS is still reading the old one.
2. **Account for the bytes.** `napi_adjust_external_memory(+n)` on allocation and `(-n)` in the finalizer (ADR-091 Invariant 2).
3. **Delete the `slice()`.** Return the `Buffer` directly from `ipcMain.handle` — structured clone copies once. If a typed view is needed in the renderer, create a view (`new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)`), which allocates a view, not a copy.

Resulting count: $\;1$ (IPC) only.

### Probe

On the 25k fixture:

- Add a Rust counter of bytes cloned in `cached_tree`; assert **0** on cache hits.
- In the renderer, `process.memoryUsage()` is unavailable; instead read `performance.measureUserAgentSpecificMemory()` or assert via `webContents.getProcessMemoryInfo()` in main that a single `get_vault_tree` raises renderer memory by ≈ snapshot size, not 2×.
- Assert graph-open time improves proportionally; record before/after in `docs/benchmark-stats.md`.

---

## 5. Allocator — ADR says mimalloc, the shipping addon uses glibc

> **Status: fixed 2026-11-02** — `mimalloc` is the global allocator
> (`crates/basalt-napi/Cargo.toml:22`) and `trimMemory()` is wired on blur and
> post-indexing (`apps/desktop/src/main/index.ts:113,124`). The "Current"
> section below records the pre-fix state.

### Theory

For a long-lived, heavily concurrent process, allocator behavior is dominated by **arena layout and page-return policy**, not raw `malloc` speed:

- **glibc malloc** gives each thread its own arena (up to `8 × cores` on 64-bit). Freed chunks stay in per-arena free lists, and whole arenas are only released under specific `M_TRIM_THRESHOLD` conditions. Great throughput, poor RSS behavior for a desktop app that indexes in bursts and then goes idle.
- **mimalloc** uses per-thread heaps, segregated free lists, and exposes `mi_collect()` — an explicit, cheap "return pages to the OS" operation. That is why ripgrep and VS Code use it, and why an app can *trim on window blur* without a stall.

### Current

- `crates/basalt-napi/Cargo.toml` has **no** `mimalloc` dependency, and there is no `#[global_allocator]` in `crates/basalt-napi/src/lib.rs`. The shipping Electron core therefore uses glibc malloc on Linux and the system allocator elsewhere.
- mimalloc *is* declared in the legacy Tauri crate (`crates/basalt-napi/Cargo.toml:64-65`, `src/main.rs:4` with `mi_option_set(mi_option_purge_delay, 0)`) — the decision was never carried across the migration.
- `crates/basalt-napi/src/lib.rs:81` defines `trim_memory()` (calling `libc::malloc_trim(0)` on Linux) and `apps/desktop/src/main/rpc/nativeBridge.ts:60` exposes it — but **nothing calls it**. `grep -rn "trim" apps/desktop/src/main/{index,window}.ts` → no matches.

So: the allocator the ADR specifies is absent, and the mitigation for the allocator that *is* present is dead code.

### Why it's bad

- **Fragmentation becomes permanent RSS.** Parallel indexing (Rayon, 25k parses) plus Tokio workers create many arenas. After a big index, freed AST/`String`/`Vec` volume sits in per-arena free lists; RSS stays high even though the data is gone. This is the allocator-layer explanation for the "Basalt uses more RAM than Obsidian at volume" observation from earlier benchmark work — it is not a V8 problem and not a leak in the classic sense.
- **The migration silently dropped a documented invariant.** ADR-091 §3 lists "Global Allocator: mimalloc with explicit mi_collect() trim hooks" as part of the architecture. The shipped binary does not have it, so every memory claim in the ADR is currently unbacked.
- **`trim_memory()` being dead** means even the glibc mitigation never runs; the function is a false signal to future readers.

### Fix

```rust
// crates/basalt-napi/src/lib.rs
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;
```

- At init, set `mi_option_set(mi_option_purge_delay, 0)` — reuse the constant and comment already present in `crates/basalt-napi/src/main.rs:9` (libmimalloc-sys does not export `mi_option_t` for this option).
- `trim_memory()` becomes `mi_collect(true)` plus the existing `malloc_trim(0)` (harmless, and useful if glibc arenas exist for any indirectly-linked library).
- **Wire the caller.** Invoke `nativeBridge.trimMemory()` on:
  1. `browser-window-blur` — off the interactive path,
  2. after `vault://indexing-complete`,
  3. on vault switch (after the old session drops).

Measurable target: after reindex + blur + trim, PSS returns to within ~10 % of the pre-index baseline instead of plateauing at peak.

### Probe

On the 25k fixture: record PSS before index, at peak, and 5 s after a blur-triggered trim (`docs/resource-baseline-release-25k.md` has the harness). Compare against the committed baseline; the delta is the win to record in `docs/benchmark-stats.md`.

---

## 6. Where Basalt stands against world-class Electron apps

| Dimension | **Basalt (today)** | **VS Code** | **1Password 8** | **Obsidian** |
|---|---|---|---|---|
| Compute location | Native addon **in main process** | `utilityProcess` children; main is a shell | Rust core behind a process boundary | Renderer V8 (single-threaded) |
| Renderer ↔ core transport | `ipcRenderer.invoke` → `ipcMain` → NAPI (extra hop) | Direct `MessagePort` to utility process | Local socket / named pipe | IPC to a light main |
| Payload encoding | `serde_json::Value` both directions | `VSBuffer` binary envelopes, typed channels | `typeshare`-generated DTOs | JSON / structured clone |
| Event bus | **Split-brain:** producer wired, consumer dead | Multiplexed typed channels with backpressure | Pushed event stream with client filters | Custom JS event bus |
| Native memory accounting | None (`adjust_external_memory` absent) | Explicit accounting | Explicit accounting | N/A |
| Allocator | glibc / system (ADR promises mimalloc) | Tuned + explicit trims | mimalloc/jemalloc with purge | V8 flags only |
| Crash blast radius | **Whole app dies** | Process isolated, respawned | Core reconnectable | Renderer crash = window gone |
| UI engine | React 19 + Zustand | Custom + Monaco (uncontrolled) | React + custom layout | **Imperative TS, no React** |
| Search / graph compute | **Rust: Tantivy + WebGL2 (best in class)** | Rust (ripgrep) / C++ | Rust | JS (its bottleneck) |

**Where Basalt is already ahead:** Rust-side search (Tantivy BM25 + Nucleo) and WebGL2 graph compute. Obsidian runs both in JavaScript — that is its 25k-note ceiling. Basalt's backend is genuinely better; the gap is entirely in the **boundary engineering** (findings 1–5), not in the domain crates.

**Where Obsidian is ahead:** the UI layer. No React reconciler, no VDOM diffing, direct DOM updates from CodeMirror 6. Basalt cannot match that per-keystroke overhead by optimizing React; it must *contain* it:

- CodeMirror 6 must stay uncontrolled — keystrokes never enter React state.
- Zustand selectors must be primitive/`useShallow` — no whole-store destructuring.
- All long lists virtualized (`@tanstack/react-virtual`) — file tree, search, tags, backlinks.

---

## 7. Sequencing and why

| Order | Item | Why here |
|---|---|---|
| 1st | **§3 event bus** | Silent, user-visible data staleness today. ~1 h to fix, unblocks plugin UI and external-edit sync. |
| 2nd | **§5 allocator** | One hour; directly falsifiable against the memory numbers that justified the whole Electron migration. |
| 3rd | **§4 binary path** | Half a day; removes a main-thread memcpy from the hottest large-payload path. |
| 4th | **§2 typed RPC** | 1–2 days; prevents the alias-drift class of bug and makes §1's re-plumbing mechanical. |
| 5th | **§1 utilityProcess** | 3–5 days; touches every seam, so it must come last — otherwise the broken event bus and triple-copying binary path get re-ported across a new boundary. |

**Hard dependencies:**
- §1 depends on §3 and §4 being correct first (moving them early means moving bugs).
- §2 (typed `Args` structs) is what makes the §1 re-plumbing a table change instead of a rewrite — if you reorder, do §2 before §1.
- §4 and §5 are independent of everything else and can run in parallel.

---

## 8. Verification playbook (single sheet)

```bash
# 1. Event bus — expect a tree row update within ~150 ms
touch "$VAULT/foo.md"

# 2. Allocator — PSS before / peak / after trim
bun run scripts/bench/resource-report.ts --vault "$VAULT_25K"

# 3. Binary copies — 0 clones on cache hit
cargo test -p basalt-napi cached_tree

# 4. Typed RPC — dispatch table == generated TS union

# 5. Process isolation — window survives a core crash
kill -SEGV "$CORE_PID"
```

Each of §1–§5 above names its specific probe; this list is the aggregate smoke path.

---

## 9. What this audit did **not** verify

State the limits explicitly:

- **No runtime measurement performed.** All numbers quoted are from existing committed baselines (`docs/resource-baseline-release-25k.md`, `docs/benchmark-stats.md`) or from reasoning about copy counts — not from a fresh run in this pass.
- **`cmake`/packaging not audited.** ASAR unpacking, `asarUnpack` config, Windows code-signing of the `.node`, and AppImage layout were out of scope.
- **Plugin host (wasmtime) not audited** beyond its crash-isolation implication.
- **Frontend React performance not measured.** The Obsidian comparison in §6 is architectural, not benchmarked here; the existing `dev:editor-benchmark` commands are the tool for that.
- **`boot`/indexing internals not profiled.** `commands/boot/perform.rs` was read for shape, not timed.

If any of these matter before acting, they should be measured first — particularly §5, whose entire justification is a memory claim that deserves a fresh number on the current binary.

---

## 10. Follow-up decision needed

Findings 1–5 change invariants already recorded in ADR-091 (allocator, external-memory accounting, event queue bound). The **per-item conformance checklist is now tracked in [ADR-091 §8](../adr/foundations/091-desktop-runtime-migration-electron-napi.md#8-conformance-status-verified-2026-11-02)**; this document remains the narrative "why".

1. ~~**Amend ADR-091** with a post-migration conformance section.~~ **Done 2026-11-02** — ADR-091 §8 records every seam, invariant, and dead-code item with evidence and a "definition of complete".
2. **Write ADR-092** "Electron main-process compute isolation via `utilityProcess`" — only for §1, which is a genuine topology change, not a conformance gap. §2–§5 are all covered by ADR-091 §8.

Recommendation: amend ADR-091 for §2–§5 (already done, tracked there); write ADR-092 only when §1 is actually undertaken.
