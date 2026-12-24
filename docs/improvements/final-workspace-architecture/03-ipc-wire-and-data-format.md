# 03 — Rust ↔ Core ↔ Renderer v5 Wire, Lifecycle & Columnar Tree

> Grounded in `crates/basalt-napi` (`router.rs`, `lib.rs`, `ipc/contract.rs`,
> `ipc/manifest.rs`, `core/change.rs`, `core/session.rs`), `apps/desktop/src/core/`,
> `apps/desktop/src/main/coreHost.ts`, `packages/platform/src/directTransport.ts`,
> `wire/directFrame.ts`, and `features/vault/lib/binaryTree.ts`. Final contract:
> ADR-0153.

## 1. Current Cost (Replaced)

- Standard JSON query paid 12 steps (renderer JSON encode → MessagePort clone →
  Core decode/parse → N-API V8→`Value` walk → typed args → handler → `Value`→V8
  → Core stringify/encode → MessagePort clone → renderer parse).
- `open_note_bundle` cloned cached note text and JSON-escaped it through all 12
  steps.
- Bulk `get_vault_tree` paid 4 payload copies (including a 4-byte `"null"`
  JSON prefix) and inflated ~250k JS objects during decode.
- Push events detoured Rust → Core `parentPort` → Main → renderer.

## 2. Clean v5 Direct Frame Protocol

v4 is replaced outright; renderer and Core ship together and no v4 runtime
parsing path remains.

**Header fields:** magic, version, kind, flags, request id, `coreInstanceId`,
`vaultEpoch`, JSON length/body presence, and an explicit event frame kind.
The payload section carries a small JSON envelope plus optional raw binary
body.

- **Rust owns** all framing, dispatch, argument parsing, coded error envelopes
  (malformed frame, unknown command, validation error, panic), and response
  framing. It writes headers + JSON (`serde_json::to_writer`) / raw binary into
  one response buffer.
- **Core is a byte forwarder** for requests, responses, and event frames. No
  Core-side V8 object materialization, JSON parse/stringify, or frame re-copy.
- The TypeScript decoder/reference dispatcher remains only as a test oracle and
  minimal addon-failure fallback; parity tests compare it against Rust framing
  for success, coded errors, malformed/unknown commands, validation, panics,
  byte input, binary-body reads, event frames, epoch transitions, pre-attach
  replay, port replacement, and payload limits.

## 3. Rust-Owned `(coreInstanceId, vaultEpoch)` Fencing

- `coreInstanceId` is generated once per Core process; `vaultEpoch` increments
  on every session switch/clear.
- Bootstrap/activation handshake tells the renderer the active pair.
- Ordinary requests carry expected identity; responses carry current identity;
  stale replies are rejected with `stale_generation`.
- `set_vault` transitions from old to new epoch in one defined response.
- Port replacement/close (Core crash/respawn) settles in-flight calls with
  `core_restarted`, adopts the new `coreInstanceId`/`vaultEpoch`, emits
  `vault:reset{reason:"core-respawn"}`, and rejects late old-instance frames.
  A new `coreInstanceId` is never rejected as `< oldGeneration`.
- Every event carries the pair, including `indexing-progress` and
  `indexing-complete`, so a switch cannot drop early indexing events.

Tests cover vault switch, Core respawn, stale event/reply, first indexing event,
and generation-advanced reset.

## 4. Direct Events & Main Lifecycle Channel

All Rust-origin renderer events use framed event messages
(`DirectFrameKind.Event`) on the direct `MessagePort`. `DirectTransport`
exposes event subscription; `eventIngress` consumes it for vault events while
platform IPC remains for `app://request-close` and plugin-host topics. Event
frames do not count as `dropped` request responses.

Core keeps:

1. a bounded 64-frame pre-attach ring buffer plus `latestStage` replay in order
   when a port attaches; overflow emits one `vault:reset`;
2. strict FIFO ordering between event frames and RPC responses on the shared
   port;
3. a replaceable `activePort`: receiving a new `core-port` on HMR/reload closes
   and detaches listeners from the prior port and rejects late old-port frames.

**Main lifecycle channel:** Main receives only explicit lightweight
notifications — `active-vault` (path or null) on boot, `set_vault`, clear/close,
and reset, plus `indexing-complete` for memory trim and bench markers. No Core
or Main response-JSON snooping or hot-event JSON parsing. Main-to-renderer host
events stay on preload IPC. On respawn, lifecycle `active-vault` arrives
before/with `vault::stage`; a failed `set_vault` does not clear the mirror.

Transport timeouts/aborts discard responses without pretending to cancel Rust
work; cancellable search channels are the explicit exception via their
tickets. Payload/event limits and dropped-event accounting are specified and
tested.

## 5. Complete Generated Contract Tables

`manifest.rs` + codegen emit 100% of cross-boundary tables:

1. `endpoint-table.ts`: query endpoints, bulk/binary endpoints, byte-input
   endpoints, host endpoints (imported by Core/preload, deleting TS mirrors).
2. `error-codes.ts`: runtime `Set` of every `ErrorCode` value.
3. `settings-schema.generated.ts`: canonical key → explicit scope + default.
4. A generated `binaryBody` response kind in `EndpointSpec`/transport tables.

`CODED_ENDPOINTS` collapses into `ENDPOINTS`, so every endpoint returns typed
`CodedError` with no string-matched fallback or legacy aliases. The commands
manifest (`packages/commands/src/commands.json`) is validated unfiltered
one-to-one against declarations, separate from IPC endpoint tables.

## 6. `open_note_bundle` Binary-Body Endpoint

`open_note_bundle` becomes a generated binary-body endpoint:

- JSON section: tiny `{ rev, viewState }` metadata;
- binary section: raw UTF-8 markdown bytes from disk or Rust cache.

The cache read path returns `Arc<str>`/bytes so the body is written directly
without an owned `String` clone, JSON escaping, or JSON parsing. Invalid UTF-8
or file errors are coded errors, never silent replacement. `open_note`/
`open_note_with_rev` remain JSON queries for small non-editor callers. Tests
cover large notes (>512 KB cache bypass) and UTF-8.

## 7. Versioned Columnar `VaultTreeIndex`

`get_vault_tree` keeps BTRE v4 bytes; renderer decodes directly from bytes into
a versioned columnar read model owned by `app.vault`:

- typed columns (`flags`, `depth`, `childCount`, `mtime`, `ctime`) with decoded
  string columns using one shared `TextDecoder`, O(1) path lookup;
- link-key lookup stores row index and rank in separate representations; never
  pack/ sort packed integers; preserve `linkKeyRules` candidate ordering and
  exact-scope rank filtering;
- ancestor-stack visibility matches existing visual filtering on nested/
  out-of-order/empty open-folder sets; visible-row query results are cached by
  `(treeVersion, openFoldersVersion, sortOrder)`;
- Rust owns sorting and cached sort-order bytes; `openFolders`/sort order are
  not fields of the index;
- metadata updates are copy-on-write, bump version, and notify through the tree
  signal; readers see immutable snapshots; `mtime-*`/`ctime-*` sort changes
  still schedule a tree refresh;
- malformed decode retains the previous index;
- a `toFlatNodes()` compatibility adapter may serve migrating consumers.

Tests: malformed/truncated frames, BTRE versions 1/2/4, Unicode/emoji/NFC
paths, duplicate paths, count mismatch, leaf tags outside 1..5, duplicate link
keys, visibility equivalence, sort/revision behavior. Measure heap/time before
and after; do not assume the ~250k allocation reduction claim until measured.

## 8. No Generic Frontend Cache Layer

Delete module-global preview/transclusion/preview-trace/folder-thumbnail/search
parse caches and their service-store invalidation hook (ADR-0152). Reusable
note/file/tree/search/graph caching belongs to Rust Moka/redb/Tantivy; only
bounded view/controller-local presentation state (e.g. CodeMirror thumbnail/
embed) survives if profiling proves it necessary.
