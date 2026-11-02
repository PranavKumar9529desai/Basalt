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
| Vault tree, JSON payload at 25k notes | ~8 MB, ~198 ms on the invoke path | `apps/desktop/src/renderer/features/vault/types.ts:132` |
| Vault tree, BTRE binary at 25k notes | ~550 KB typed-array scan | `apps/desktop/src/renderer/features/vault/lib/binaryTree.ts:15` |
| Graph snapshot | BGRP binary, already columnar | `crates/basalt-vault/src/snapshot.rs:447` |
| 1 MB JSON over `MessagePort` | 21.5 ms p50 | [electron-bench](https://github.com/ZacWalk/electron-bench) |
| 1 MB `ArrayBuffer` transferred | 3.2 ms p50 | same |
| `invoke` vs direct `utilityProcess` port, 10k msgs | 1672 ms vs 140 ms main-process CPU | same |

The tree and graph are already binary. The remaining cost is **copies**, not
encoding, for those two paths; encoding is still the cost for every JSON command
and every event.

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

### 1.3 Non-goals

- No change to the write choke-point, cache format, index format, or plugin WIT.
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
  P == "P1/P2/P3: MessagePort (binary frames, transfer)" ==> N
```

| Plane | Traffic | Format | Transport |
|---|---|---|---|
| **P0 control** | dialogs, settings, window chrome, plugin enable | JSON | `ipcRenderer.invoke` → main |
| **P1 query** | note body, search page, backlinks, calendar | 16-byte envelope + MessagePack | `MessagePort` request/response |
| **P2 bulk** | vault tree, graph, result sets, tag index | columnar block in one `ArrayBuffer` | `MessagePort`, transfer list |
| **P3 events** | watcher, indexing, plugin notices | `u16` method id + MessagePack | `MessagePort`, fire-and-forget |

### 2.1 Frame format (little-endian)

```
u32 magic "BAST" | u8 version | u8 kind | u16 method | u32 requestId | u32 payloadLen | payload
kind: 1=request 2=response 3=error 4=event 5=cancel
```

### 2.2 Columnar block (P2)

```
u32 magic "BTC1" | u16 version | u16 kind | u32 generation
u32 rowCount | u32 colCount | u32 colOffsets[colCount+1] | columns | string blob
```

The renderer builds `Uint32Array`/`Float32Array`/`Uint8Array` views over the
received buffer. No parse step, no per-row object allocation, except where a
consumer genuinely needs objects (see §7, tree materialization).

### 2.3 Ownership

- Rust owns snapshot bytes as `Arc<[u8]>`; a `Buffer` is created as an external
  buffer with a finalizer that drops the leaked `Arc`.
- Every external buffer calls `napi_adjust_external_memory(+bytes)` on creation
  and `-bytes` in the finalizer (ADR-091 Invariant 2).
- A buffer carries its `generation`; a newer generation invalidates old views.
  Rust must not free an `Arc` while a view exists — the refcount is the guard.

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

**Exit:** numbers exist for all four planes; no behavior change.

### Phase 1 — Bulk plane (P2)

**1a. Spike (half day): external-buffer transfer.**
Verify whether a napi external `Buffer` can be posted over `MessagePortMain`
with itself in the transfer list, or whether Electron detaches/copies it.
Fallback if unsupported: one copy in main, documented. This decides the
expected copy floor before code is written.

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
  cannot pass ports.
- `packages/platform/src/corePort.ts`: `connectCore()` resolves once and
  exposes `request(frame)` / `bulk(frame)`.
- Main holds the other end and calls the addon until Phase 4 moves it.

**1d. Cut over binary commands.**
- `get_vault_tree` and `get_graph` move to the port.
- Delete `basalt:rpc_binary`, the `BINARY_COMMANDS` map in the preload, and the
  `raw.buffer.slice()` line.
- `refreshTree.ts`, `routes/index.tsx`, `usePeriodicNotes.ts`,
  `graphData.ts` switch to `core.bulk(...)`.

**Probe:** byte-identical output to the old path; copy counter equals the
expected floor from 1a; tree refresh and graph open timings recorded.

**Exit:** at most one copy from Rust into the renderer, and `tsc` + lint green.

### Phase 2 — Compact codec (P1 + P3)

- `crates/basalt-napi/src/wire/`: frame encode/decode, `rmp-serde` payloads.
- `packages/platform/src/wire/`: `@msgpack/msgpack` encode/decode.
- Command arguments become typed structs on the hot methods, decoded from
  MessagePack, replacing `serde_json::Value` on those paths.
- Events: intern event names to `u16` at handshake; `events.rs` emits a frame
  instead of a JSON `String`; the preload dispatches by id.
- Watcher delta events carry `{generation, changed_ids[]}`, not the tree.

**Probe:** event wire size and delivery latency before/after; plugin registry
events still reach `usePluginBridge`; `dropped_count` still bounded.

**Exit:** no JSON payload above 16 KB on any path (debug assertion at the seam).

### Phase 3 — Typed contract

- `crates/basalt-napi/src/commands/registry.rs`: one table —
  `{ id, name, kind, decode, dispatch }`.
- Generator: `scripts/gen-ipc.mjs` reads the table (or a small Rust bin emits
  JSON) and writes `packages/platform/src/generated/commands.ts`.
- `router.rs` dispatches through the table; the 460-line `match` is deleted
  module by module as each command moves.
- `packages/platform` exposes `invoke` typed against the generated union.

**Probe:** adding a command on one side only fails `tsc`; unknown method id
returns a structured error, not a stringly `Unknown command`.

**Exit:** zero hand-written command strings in app code.

### Phase 4 — Utility process

- `apps/desktop/src/main/coreHost.ts`: `utilityProcess.fork` with the addon
  entry; supervisor on `exit`/`crash`.
- `apps/desktop/src/core/index.ts`: loads `libbasalt.node`, receives the port,
  starts the dispatcher.
- Main brokers the port and stops touching domain data.
- A core crash resets the generation and emits `core://restarted`; the renderer
  rehydrates from disk/cache. Unsaved CM6 buffers live in the renderer and
  survive by construction.
- Wrap the two raw watcher threads (`core/watcher.rs:53`, `:316`) in the same
  panic boundary the router uses (audit §1 "background threads").

**Probe:** kill the core process mid-session; the window stays alive, the core
restarts, and the tree/search work again without an app restart.

**Exit:** main-process CPU no longer scales with domain traffic; crash of the
core is recoverable.

### Phase 5 — Cleanup and records

- Delete superseded surfaces (`invokeBinary` if the port owns binary,
  `BINARY_COMMANDS`, any dead adapter arms).
- Update ADR-091 §8, the audit header, and `docs/benchmark-stats.md`.
- `bun run lint`, `bunx tsc --noEmit`, `cargo clippy -D warnings`,
  `cargo test --workspace`.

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

A `MessagePort` transfer avoids the JS-heap copy **within** a process; crossing
a process boundary still serializes the bytes into the IPC transport. True
zero-copy across processes needs shared memory, which brings manual lifetime
management and COOP/COEP constraints. ADR-091 Invariant 3's "zero-copy" applies
to Rust↔V8 **in-process**; this plan does not extend it across processes.

---

## 5. Contracts

1. **C1 — Copy floor.** At most one cross-process copy per bulk result; zero
   in-process copies on a cache hit. A debug counter asserts it.
2. **C2 — No JSON over 16 KB.** Enforced at the transport seam in debug builds.
3. **C3 — Self-describing buffers.** `{magic, version, kind, generation}`;
   mismatch is a hard error, never a silent fallback to an empty result.
4. **C4 — Generation discipline.** A consumer drops views before requesting a
   newer generation; Rust never frees an `Arc` that V8 still holds.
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
| Frame codec (Rust) | `crates/basalt-napi/src/wire/{frame,codec}.rs` |
| Command table | `crates/basalt-napi/src/commands/registry.rs` |
| Generated TS | `packages/platform/src/generated/commands.ts` |
| Port client | `packages/platform/src/corePort.ts` |
| Port broker (main) | `apps/desktop/src/main/rpc/portBroker.ts` |
| Core entry (utility process) | `apps/desktop/src/core/index.ts` |
| Preload handoff | `apps/desktop/src/preload/index.ts` |
| Stats | `crates/basalt-napi/src/ipc_stats.rs`, `scripts/bench/ipc-report.mjs` |

---

## 7. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| External buffer cannot be transferred over `MessagePortMain` | Copy floor becomes 2 in main | Phase 1a spike decides before 1b lands; fallback documented, not hidden |
| `contextBridge` cannot expose a `MessagePort` | Handshake fails | Use the documented `window.postMessage(..., [port])` transfer from preload |
| utilityProcess cannot load the ASAR-unpacked addon | Phase 4 blocks | Verify `process.resourcesPath/native/libbasalt.node` inside the child before moving commands |
| Generation race: snapshot replaced while a view is live | Use-after-free | `Arc` refcount + generation check (C4); probe with forced refresh during a graph read |
| Tree decoder materializes 25k objects | Remaining 20–40 ms on refresh | Out of scope here; measure in Phase 1 and open a separate plan if it dominates |

---

## 8. Definition of done

1. All four planes exist and are the only paths for their traffic (C7).
2. The copy counter shows the Phase 1a floor on a 25k vault, on a cache hit.
3. No JSON envelope above 16 KB remains in the hot paths.
4. Commands are typed by generation; the stringly router is gone.
5. The core runs in a `utilityProcess`; killing it does not kill the window.
6. ADR-091 §8, the audit header, and `benchmark-stats.md` reflect measured
   numbers, not targets.
