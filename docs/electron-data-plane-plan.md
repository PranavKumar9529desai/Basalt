# Electron Core Data Plane — End-to-End Plan

- **Status:** Proposed (2026-11-02)
- **Branch:** `feat/electron-napi`
- **Extends:** [ADR-091](adr/foundations/091-desktop-runtime-migration-electron-napi.md) §3.1 and §4
- **Evidence:** [Electron + napi-rs architecture audit](research/electron-napi-architecture-audit.md) §1–§5
- **Scope:** the transport between renderer, Electron main, and the Rust core. UI, editor, and indexing behavior are unchanged.

---

## 1. Why this plan exists

ADR-091 fixed the *host* (Electron instead of Tauri) and ADR-091 §8 records what
conforms. It did not specify the **data plane**: what crosses each boundary, in
what format, owned by whom, and how many times it is copied.

The audit ranked the failures; this plan sequences the fixes so each phase is
independently shippable and independently provable.

### 1.1 Measured starting point

| Fact | Value | Source |
|---|---|---|
| Vault tree, JSON payload at 25k notes | ~5–8 MB, ~198 ms on the invoke path (the two in-repo notes disagree on size) | `apps/desktop/src/renderer/features/vault/types.ts:132` (5 MB), `apps/desktop/src/renderer/features/vault/lib/binaryTree.ts:15` (8 MB) |
| Vault tree, BTRE binary at 25k notes | ~550 KB typed-array scan | `apps/desktop/src/renderer/features/vault/lib/binaryTree.ts:15` |
| Graph snapshot | BGRP: raw `u32`/`f32` edge and weight arrays **plus a JSON node-metadata block** | `crates/basalt-vault/src/snapshot.rs:447-457` |
| 1 MB JSON over `MessagePort` | 21.5 ms p50 | [electron-bench](https://github.com/ZacWalk/electron-bench) |
| 1 MB `ArrayBuffer` transferred | 3.2 ms p50 | same |
| `invoke` vs direct `utilityProcess` port, 10k msgs | 1672 ms vs 140 ms main-process CPU | same |

The tree and graph are already binary. The remaining cost is **copies**, not
encoding, for those two paths; encoding is still the cost for every JSON command
and every event. The benchmark numbers below are external and directional:
Phase 0 records Basalt's own baseline before any format decision is finalized.

The copy counts in §1.2 are copies **the application controls**. Chromium's
IPC serialization copy at a process boundary is not observable from application
code and is budgeted separately (see §4.3).

### 1.2 Copy budget today (`get_vault_tree`, ~550 KB)

| # | Where | Code | Cost |
|---|---|---|---|
| 1 | Rust cache read clones the cached `Vec<u8>` | `crates/basalt-napi/src/core/session.rs:145` (`cached_tree`) | 1 memcpy |
| 2 | `Buffer::from(Vec<u8>)` → V8 | `crates/basalt-napi/src/commands/router.rs:481` | 0 (external) or 1 (fallback) |
| 3 | Electron main re-slices before returning | `apps/desktop/src/main/rpc/index.ts:27` | 1 memcpy |
| 4 | `ipcMain.handle` return → renderer | Electron structured clone | 1 cross-process memcpy |
| 5 | Renderer builds views | `binaryTree.ts:31` | 0 |

Three to four copies per refresh. The Rust-side clone (1) and the main-side
slice (3) are pure waste; (4) is the floor until the core owns a port directly.
The audit §4 records the same finding; this table is the implementation
accounting and is authoritative for current line numbers.

### 1.3 Non-goals

- No change to the write choke-point, the on-disk cache (redb) or index (Tantivy)
  formats, or plugin WIT. Wire formats may change; storage formats do not.
- No shared-memory ring buffer in this plan (evaluated in Phase 1 only if the
  measured copy dominates; see §7).
- No FlatBuffers/Cap'n Proto adoption. The benchmarks show a decode win paid for
  with a slower encoder and a 43% larger wire; for homogeneous columns a typed
  array is strictly better (see §4.2).

---

## 2. Target model

Four planes over one `MessagePort`, one control path over `invoke`.

```mermaid
flowchart LR
  subgraph R["Renderer"]
    UI["features · stores · views"]
  end
  subgraph S["Transport seam: packages/platform"]
    P["invoke() · listen() · core.request() · core.bulk()"]
  end
  subgraph M["Electron main"]
    H["lifecycle · dialogs · protocol.handle<br/>port broker at boot"]
  end
  subgraph C["Rust core"]
    N["libbasalt.node"]
  end
  UI --> P
  P -- "P0 control: invoke (JSON)" --> H
  H -- "forward" --> N
  P == "P1/P2/P3: MessagePort (binary frames)" ==> N
```

| Plane | Traffic | Format | Transport |
|---|---|---|---|
| **P0 control** | dialogs, settings, window chrome, plugin enable | JSON | `ipcRenderer.invoke` → main |
| **P1 query** | note body, search page, backlinks, calendar | 16-byte envelope + MessagePack | `MessagePort` request/response |
| **P2 bulk** | vault tree, graph, result sets, tag index | columnar block in one `ArrayBuffer` | `MessagePort` (one IPC copy) |
| **P3 events** | watcher, indexing, plugin notices | `u16` method id + MessagePack | `MessagePort`, fire-and-forget |

### 2.1 Frame format (little-endian)

```
u32 magic "BAST" | u8 version | u8 kind | u16 method | u32 requestId | u32 payloadLen | payload
kind: 1=request 2=response 3=error 4=event 5=cancel
```

### 2.2 Bulk encoding (P2)

P2 does not invent a third format. The tree keeps BTRE
(`encode_flat_tree_binary` / `decodeBinaryTree`) and the graph keeps BGRP
(`crates/basalt-vault/src/snapshot.rs`); both already cross as bytes. Two
changes:

- BGRP's node-metadata block is JSON between the header and the edge arrays
  (`snapshot.rs:447-457`). Phase 1 moves those fields into columns so the whole
  snapshot is parse-free.
- New bulk results (search page, tag index) reuse the same discipline: fixed
  header, column offsets, raw arrays, one string blob.

A generic shared header is introduced only when a third bulk result exists. No
speculative container format.

### 2.3 Ownership

Phases 1–3 run the core in main, so Rust↔V8 is in-process:

- Rust owns snapshot bytes as `Arc<[u8]>`; the `Buffer` is an external buffer
  whose finalizer drops the leaked `Arc`.
- Every external buffer calls `napi_adjust_external_memory(+bytes)` on creation
  and `-bytes` in the finalizer (ADR-091 Invariant 2).
- A buffer carries its `generation`; a newer generation invalidates old views,
  and the `Arc` refcount keeps the bytes alive while a view exists.

Phase 4 changes this. Once the core is a separate process, the renderer never
holds Rust memory: the snapshot is serialized into the IPC transport. The
`generation` then guards **staleness only** — a view is discarded when a newer
snapshot supersedes it — and is no longer a memory-lifetime mechanism.

**Measured constraint (2026-11-02):** Electron's V8 memory cage rejects
external buffers, so the Rust→V8 boundary is **always one copy** even on the
`from_external` path (<https://www.electronjs.org/blog/v8-memory-cage>). The
achievable floor for a cache hit is therefore one Rust→V8 copy plus one IPC
copy. The port removes the extra `Arc → Vec` clone and the main-process hop;
it cannot remove the cage copy.

### 2.4 Standards reused from the Tauri-era codebase

This migration extends the existing conventions; it does not establish a second
set. The reference implementation is the pre-migration command layer at
`d7856167^` (`apps/tauri/src-tauri` and the old `crates/basalt-napi`): module
split, command names, and error serialization are carried over unchanged. The
transport is the only thing that changes.

- `crates/basalt-napi/commands/*.rs` stays one file per concern and every
  command stays reachable through the single router (`docs/conventions/rust.md`
  §11.5).
- Errors keep the documented wire contract: `AppError` serializes to its
  `Display` string (`docs/conventions/rust.md` §11.3). A binary error frame
  carries that same string, not a new error object.
- Typed arguments follow audit §2: one `#[derive(Deserialize)]` struct per
  command family, `deny_unknown_fields`, one canonical casing.
- Command names stay as they are; nothing is renamed as part of the transport
  change.
- UI and state rules are unchanged (`CONVENTIONS.md` §3, §7); this plan touches
  only the transport seam and the Rust command layer.

---

## 3. Phases

Each phase ends with a behavioral probe. Per `AGENTS.md`, compilation is never
sufficient evidence.

### Phase 0 — Instrument the seam

**Goal:** a copy/frame/latency counter so every later claim is measured.

- `crates/basalt-napi/src/ipc_stats.rs`: atomic counters — requests, bytes in,
  bytes out, frames, drops, external-buffer allocations.
- `apps/desktop/src/main/rpc/index.ts`: count main-side bytes and slices.
- `packages/platform/src/index.ts`: expose `ipcStats()` in the dev surface only.
- `scripts/bench/ipc-report.mjs`: drive boot, `get_vault_tree`, `get_graph`,
  `search_content`; print a table.

**Probe:** run against the 25k fixture; record baseline in
`docs/benchmark-stats.md` with the fixture path and commit SHA. Re-run after
each phase; the plan is only complete when the same script shows the deltas.

**Exit:** the report emits a fixed row set for all four planes (boot, tree,
graph, search) and re-running it reproduces those rows within noise; no
behavior change.

### Phase 1 — Bulk plane (P2)

**1a. Measure the floor (half day).**
`MessagePortMain.postMessage(message, transfer)` accepts only
`MessagePortMain[]` in `transfer` (Electron API docs), so an `ArrayBuffer`
cannot be transferred across the main↔renderer process boundary. Cross-process
payloads are structured-cloned: one IPC copy is the floor, whatever we do on
the JS side. The spike records two numbers before 1b lands:

- whether the napi external `Buffer` is copied when posted (expected: yes, once);
- the structured-clone cost for 550 KB and 5 MB frames on this machine.

The result sets the expected counter value; it does not change the design.

**1b. `Arc<[u8]>` snapshots.**
- `core/session.rs`: `cached_tree` / `cached_graph_snapshot` return
  `Arc<[u8]>`, not `Vec<u8>`.
- `host_compat.rs`: `Response` carries `Arc<[u8]>`.
- `router.rs` binary arms: `Buffer` from the `Arc`, external + finalizer +
  `adjust_external_memory`.

**1c. Port handshake.**
- Main, after `did-finish-load`: `new MessageChannelMain()`; send one end to
  the renderer via `webContents.postMessage('basalt:core-port', null, [port])`.
- Preload: forward the port to the main world with
  `window.postMessage('basalt:core-port', '*', event.ports)` — `contextBridge`
  cannot pass ports. The message is not queued for an absent listener, so the
  renderer posts `basalt:core-ready` first and the preload transfers only after
  receiving it.
- `packages/platform/src/corePort.ts`: `connectCore()` resolves once and
  exposes `request(frame)` / `bulk(frame)`.
- Main holds the other end and calls the addon until Phase 4 moves it.

**1d. Cut over binary commands.**
- `get_vault_tree` and `get_graph` move to the port.
- Delete `basalt:rpc_binary`, the `BINARY_COMMANDS` map in the preload, and the
  `raw.buffer.slice()` line.
- `refreshTree.ts`, `routes/index.tsx`, `usePeriodicNotes.ts`,
  `graphData.ts` switch to `core.bulk(...)`.

**1e. BGRP node metadata (same phase, separate commit).**
Replace the JSON block (`snapshot.rs:452`) with columns — ids, kinds, tag
offsets, label blob — and bump the BGRP version. `decodeBinaryGraphSnapshot`
reads the new version; the old version stays readable for one release. Without
this, C2 cannot hold: the 25k node metadata is a JSON payload above 16 KB.

**Probe:** tree bytes are byte-identical to the old path; the graph renders
identically under the new BGRP version; the app-controlled copy counter is zero
on a cache hit; frame bytes show exactly one IPC serialization copy; tree
refresh and graph open timings are recorded.

**Exit:** zero app-controlled copies on a cache hit, one IPC copy at the
boundary, no JSON block in either bulk payload, and `tsc` + lint green.

### Phase 2 — Compact codec (P1 + P3)

**Revised after measurement (2026-11-02).** The original plan adopted MessagePack
for every query payload. That was rejected:

- VS Code's own IPC uses JSON for arbitrary objects and raw `VSBuffer` for
  bulk; object-shaped payloads go through V8's optimized `JSON.parse`, which is
  faster than a MessagePack decode in JS.
- The bulk plane already avoids serialization entirely (typed arrays).
- The remaining measurable waste was the **event envelope**: Rust
  `to_string` → main `JSON.parse` on every event.

What shipped:

- Frames are a 16-byte binary header plus a UTF-8 command name (request) or raw
  snapshot bytes (response).
- Event envelopes cross the N-API seam as `serde_json::Value`, so main forwards
  the object directly — no `to_string`, no `JSON.parse`.
- Event-name interning is deferred: event payloads are small and already
  coalesced upstream.

Not done: MessagePack for P1, watcher delta events. MessagePack can return if a
future query payload is large, object-shaped, and measured hot.

### Phase 3 — Typed contract

Follows audit §2 in the audit's order, with no shadow dispatcher.

**3a. Typed arguments.** One `#[derive(Deserialize)]` struct per command
family, `#[serde(rename_all = "camelCase", deny_unknown_fields)]`, one parse in
the existing arm. The string router stays authoritative.

**3b. Generated client types.** `typeshare` (or `ts-rs`) over those structs,
emitting into `packages/platform`; `invoke` becomes generic over a generated
command map, so a wrong key or type is a `tsc` error.

**3c. Method ids (binary plane only).** Once Phase 2 frames exist, replace the
string key with a `u16` id from one table. This is a single atomic switch of
the dispatcher: the table becomes the only router, with no period where two
dispatchers coexist. `typeshare` cannot emit a dispatch table, so a small
generator emits the Rust table and the TS union from one source.

**Probe:** the command-set test compares the Rust table against the generated
union and fails on drift; adding a command on one side only fails `tsc`.

**Exit:** zero hand-written command strings in app code, one dispatcher.

### Phase 4 — Utility process

- `apps/desktop/src/main/coreHost.ts`: `utilityProcess.fork` with the addon
  entry; supervisor on `exit`/`crash`.
- `apps/desktop/src/core/index.ts`: loads `libbasalt.node`, receives the port,
  starts the dispatcher. Builds to JS — `utilityProcess.fork` cannot run
  TypeScript — and resolves the addon from `process.resourcesPath/native/`
  (ADR-091 Invariant 1's `extraResources`, not ASAR unpacking).
- Trim after the move: `mimalloc` lives in the child, so window blur must send
  `core.trim()` over the port; the current main-side `trimMemory()` call no
  longer reaches the allocator.
- Delete `getActiveVaultRoot()`'s synchronous `config.json` read in main
  (audit §1 fix 5): the core owns the active vault and publishes it in the boot
  payload.
- Main brokers the port and stops touching domain data.
- A core crash resets the generation and emits `core://restarted`; the renderer
  rehydrates from disk/cache. Unsaved CM6 buffers live in the renderer and
  survive by construction.
- Wrap the two raw watcher threads (`core/watcher.rs:53`, `:316`) in the same
  panic boundary the router uses (audit §1 "background threads").

**Probe:** (1) start a full reindex and hold a window resize drag for 3 s;
sample `process.cpuUsage()` every 100 ms in main and assert no sample exceeds
16 ms of domain work. (2) `kill -SEGV` the core; the window stays alive, the
core restarts, and tree/search work again without an app restart.

**Exit:** those two probes pass, and blur still trims the child's allocator
(after-trim PSS below the pre-index baseline, same probe as the allocator
conformance row in ADR-091 §8.3).

### Phase 5 — Cleanup and records

- Delete superseded surfaces (`invokeBinary` if the port owns binary,
  `BINARY_COMMANDS`, any dead adapter arms).
- Update ADR-091 §8, the audit header, and `docs/benchmark-stats.md`.
- `bun run lint`, `bunx tsc --noEmit`, `cargo clippy -D warnings`,
  `cargo test --workspace`.

**Probe:** re-run the Phase 0 report and assert C1–C7 on the 25k fixture;
`grep` finds no `basalt:rpc_binary`, `BINARY_COMMANDS`, or JSON event envelope.
Build commands alone are not evidence.

**Exit:** all seven contracts hold in the report, and the grep set is empty.

---

## 4. Decisions and evidence

### 4.1 Why a port, not `invoke`, for data

`invoke` is request/response only, cannot stream, cannot transfer, and routes
every byte through main. The benchmark above shows the CPU separation (1672 ms
vs 140 ms) even when latency is indistinguishable. VS Code uses the same
mechanism: main brokers a `MessagePort`, then the two peers talk directly
(`src/vs/platform/sharedProcess/electron-main/sharedProcess.ts`).

### 4.2 Why MessagePack for P1, not a schema compiler

- VS Code's own IPC uses a 1-byte tag + varint framing and JSON **only for
  arbitrary objects**; bulk moves as `VSBuffer`.
- FlatBuffers decodes 3× faster than protobuf but encodes slower and is 43%
  larger in the Rust benchmark; it pays off only for repeated random access to
  one large struct. Basalt's bulk is homogeneous columns, where typed arrays
  win outright.
- MessagePack is schema-less (no codegen), 2–4× smaller than JSON, and has
  mature Rust (`rmp-serde`) and TS (`@msgpack/msgpack`) implementations.

Revisit only if Phase 2 measurements show decode cost dominating.

### 4.3 Why the copy floor is one, not zero

A `MessagePort` transfer moves an `ArrayBuffer` without a JS-heap copy only
between two `MessagePort`s in the same process. `MessagePortMain`'s transfer
list accepts only `MessagePortMain[]` (Electron API docs), so an `ArrayBuffer`
cannot be transferred across the main↔renderer boundary at all; it is
structured-cloned. The floor is **one serialization copy per cross-process
result**, which no application-side technique removes without shared memory
(`SharedArrayBuffer` brings manual lifetime management and COOP/COEP
constraints). ADR-091 Invariant 3's "zero-copy" applies to Rust↔V8
**in-process**; this plan does not extend it across processes.

---

## 5. Contracts

1. **C1 — Copy floor.** On a cache hit: one Rust→V8 copy (V8 memory cage) and
   one IPC copy, with **zero** cache-materialization clones. `ipc_stats`
   exposes `boundaryCopies` and `cacheClones` separately so the two are not
   conflated.
2. **C2 — No JSON over 16 KB.** Enforced at the transport seam in debug builds.
3. **C3 — Self-describing buffers.** `{magic, version, kind, generation}`;
   mismatch is a hard error, never a silent fallback to an empty result.
4. **C4 — Generation discipline.** A consumer discards views built from an
   older generation. In-process (Phases 1–3) the `Arc` refcount also guarantees
   the bytes outlive the view; after Phase 4 the generation is a staleness
   guard only.
5. **C5 — One command table.** RPC names and argument shapes exist once, in
   Rust; TypeScript is generated.
6. **C6 — Bounded in both directions.** Events: coalesce-by-key ring, drop
   oldest, count drops. Queries: max in-flight per method, timeout, cancel frame.
7. **C7 — `invoke` is control-only.** After the port handshake, no domain data
   travels through `ipcMain.handle`.

---

## 6. File map

| Concern | Path |
|---|---|
| Frame codec (single source, both processes) | `packages/platform/src/wire/frame.ts` |
| Typed command args | `crates/basalt-napi/src/commands/args.rs` |
| Port client | `packages/platform/src/corePort.ts` |
| Core supervisor (main) | `apps/desktop/src/main/coreHost.ts` |
| Core entry (utility process) | `apps/desktop/src/core/index.ts` |
| Addon resolution | `apps/desktop/src/core/addon.ts` |
| Preload handoff | `apps/desktop/src/preload/index.ts` |
| Stats | `crates/basalt-napi/src/ipc_stats.rs` |

---

## 7. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| `MessagePortMain` cannot transfer `ArrayBuffer`s | One IPC copy is unavoidable | Treated as the floor (§4.3) and budgeted in Phase 1a, not worked around |
| `contextBridge` cannot expose a `MessagePort` | Handshake fails | `window.postMessage(..., [port])` from the preload after a `core-ready` signal |
| The renderer is not listening when the port is transferred | Port silently dropped | Readiness handshake (Phase 1c); probe from a cold start, not a warm reload |
| utilityProcess cannot load the addon from `extraResources` | Phase 4 blocks | Verify the child can require `process.resourcesPath/native/libbasalt.node` and receive the port before moving commands |
| Generation race while a view is live (in-process only) | Use-after-free | `Arc` refcount + generation check (C4); probe a forced refresh during a graph read |
| Tree decoder materializes 25k objects | Remaining refresh cost | Measure in Phase 1; open a separate plan if it dominates |

---

## 8. Definition of done

1. All four planes exist and are the only paths for their traffic (C7).
2. The copy report shows zero cache-materialization clones on a cache hit, one
   Rust→V8 copy (V8 memory cage) and one IPC copy per frame on a 25k vault.
3. No JSON envelope above 16 KB remains in the hot paths.
4. Commands and argument shapes are generated from one Rust source; one
   dispatcher remains.
5. The core runs in a `utilityProcess`; killing it does not kill the window.
6. ADR-091 §8, the audit header, and `benchmark-stats.md` reflect measured
   numbers, not targets.

---

## 9. Implementation status (2026-11-02)

Verified against the running app on a 25,034-note vault, not from compilation.

| Item | Status | Evidence |
|---|:---:|---|
| Counters (`ipc_stats`) | ✅ | `[Core] ipc transport: {"cacheClones":0,"boundaryCopies":0,...}` on a fresh boot |
| Tree/graph caches as `Arc<[u8]>` | ✅ | `cached_tree` / `cached_graph_snapshot` return `Arc`; tests updated |
| Cache-hit fast path | ✅ | `[Core] port get_vault_tree 1642975B hit`; renderer received exactly `1642975` |
| Renderer ↔ core port | ✅ | same probe: frame sent by `coreBulk`, response resolved in the renderer |
| Main-process slice removed | ✅ | `basalt:rpc_binary` returns the Buffer directly; no `buffer.slice` remains |
| Boot seed on the legacy channel | ⚠️ by design | `index.html` invokes before the app bundle exists; steady state uses the port |
| Event envelope as a value | ✅ | `ThreadsafeFunction<serde_json::Value>`; no `to_string`/`JSON.parse` |
| Typed args (hot families) | ✅ | search, tags, tasks, autocomplete, backlinks, unlinked; `deny_unknown_fields` tests |
| Core in `utilityProcess` | ✅ | `[Core] addon .../target/debug/libbasalt.node`; main no longer loads the addon |
| Crash supervision | ✅ (observed) | a stale-addon crash respawned the child; boot then succeeded |
| Trim in the core | ✅ | `coreHost.trim()` on blur and post-index; `mi_collect` runs in the child |
| Sync `config.json` read removed | ✅ | `getActiveVaultRoot` returns `coreHost.activeVaultPath` |
| Endpoint table replaces the `match` | ✅ | `crates/basalt-napi/src/ipc/{manifest,handlers,bulk}.rs`; `route_invoke` is a binary-search lookup |
| Real panic boundary | ✅ | `FutureExt::catch_unwind` around the handler future; the old `AssertUnwindSafe` wrapper caught nothing |
| Watcher/flusher panic guards | ✅ | search flusher, notify batch, and folder refresh catch, log, and continue (`core/watcher.rs`) |
| BGRP node metadata → columns (1e) | ❌ deferred | graph still carries its JSON metadata block |
| Generated TS command map (3b) | ✅ | `scripts/gen-ipc.mjs` emits the endpoint union; `ts-rs` emits arg shapes; `invoke` is typed; `bun run lint` runs `--check` |
| Method ids (3c) | ❌ deferred | ids exist in the manifest; frames still carry the name |
| MessagePack for P1 (Phase 2) | ❌ rejected | §Phase 2 rationale: JSON for objects, typed arrays for bulk |
| Event-name interning / watcher deltas | ❌ deferred | small payloads, coalesced upstream |

### 9.1 Probes that must be re-run after any change here

```bash
# 1. native core still boots and serves the tree over the port
BASALT_DEBUG_IPC=1 ./node_modules/.bin/electron apps/desktop 2>&1 | grep '\[Core\] port'

# 2. frame codec + port correlation
bunx vitest run --project @workspace/platform

# 3. typed args
cargo test -p basalt-napi --lib commands::args

# 4. crash recovery (manual): kill the core pid while the window is open;
#    the window must survive and the next coreBulk must succeed.
```

Do not mark this plan complete until 1e, 3b, and 3c land: today the transport is
single-path, but the command contract is still hand-written on the TS side.
