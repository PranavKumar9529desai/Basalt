# ADR-0153: v5 Direct Wire Protocol, Lifecycle, Epoch Fencing, and Columnar Tree

- Status: accepted
- Date: 2026-12-24
- Cost claims: no
- Spec: issue #599
- Amends: ADR-0038, ADR-0071, ADR-0107, ADR-0119, ADR-0130, ADR-0140, ADR-0143
- Related: ADR-0149, ADR-0150, ADR-0152

## Decision

### v5 frame format replaces v4 outright

Renderer and Core ship together; there is no v4 runtime parsing path. The clean
v5 direct-port frame header carries magic, version, kind, flags, request id,
`coreInstanceId`, `vaultEpoch`, JSON length/body presence, and an explicit event
frame kind. Payload sections carry the small JSON envelope plus optional raw
binary body.

Rust owns all framing, dispatch, argument parsing, coded error envelopes
(including malformed frame, unknown command, validation error, and panic), and
response framing. Core becomes a byte forwarder for requests, responses, and
events. The TypeScript frame decoder/reference dispatcher remains only as a
test oracle and minimal addon-failure fallback.

### Rust-owned identity and fencing

`(coreInstanceId, vaultEpoch)` is Rust-owned:

- `coreInstanceId` is generated once per Core process; `vaultEpoch` increments
  on every session switch/clear.
- A bootstrap/activation handshake tells the renderer the active pair.
- Ordinary requests carry expected identity; responses carry current identity;
  stale replies are rejected with `stale_generation`.
- `set_vault` transitions from old to new epoch in one defined response.
- Port replacement/close (Core crash/respawn) settles in-flight calls as
  `core_restarted`, adopts the new core identity, emits
  `vault:reset{reason:"core-respawn"}`, and rejects late old-instance frames.
- Every event carries the pair, including `indexing-progress` and
  `indexing-complete`; adopting a new `coreInstanceId` is never rejected as
  `< oldGeneration`.

Tests assert vault switch, core respawn, stale event/reply, first indexing
event, and generation-advanced reset cases.

### Direct events and Main lifecycle channel

All Rust-originated renderer events use framed event messages
(`DirectFrameKind.Event`) on the direct `MessagePort`. `DirectTransport`
exposes a subscription for events; `eventIngress` consumes it instead of
platform raw `listen` for vault events (platform IPC remains for
`app://request-close` and plugin-host topics).

Core keeps:

- a bounded pre-attach event buffer (64 frames) plus `latestStage` replay in
  order when the port attaches; overflow emits one `vault:reset`;
- strict FIFO ordering with RPC responses on the shared port;
- a replaceable `activePort`: receiving a new `core-port` (HMR/reload) closes
  and detaches listeners from the previous port and rejects late frames from it.

Main receives only an explicit lightweight lifecycle channel: `active-vault`
(path/null) on boot, `set_vault`, clear/close, and reset, plus
`indexing-complete` for memory trim and bench markers. No response-JSON
snooping or event JSON parsing in Main or Core. Main-to-renderer host events
stay on preload IPC.

Transport timeouts/aborts discard responses without pretending to cancel Rust
work; cancellable search channels are the explicit exception through their
tickets. Payload and event limits and dropped-event accounting are specified
and tested.

### Generated contracts

`manifest.rs` + codegen generate all cross-boundary tables: query endpoints,
bulk/binary endpoints, byte-input endpoints, host endpoint tables, runtime
error-code sets, a generated `binaryBody` response kind, and the settings
schema. `CODED_ENDPOINTS`, hand-maintained TS binary/byte/error sets, legacy
aliases, and string-matched error fallbacks are deleted; every endpoint returns
typed `CodedError`. The commands manifest is validated unfiltered one-to-one
against declarations, separately from IPC endpoint tables.

### `open_note_bundle` binary-body endpoint

`open_note_bundle` is a generated binary-body endpoint: a tiny metadata JSON
section with revision (`rev`), persisted per-file `viewState`, and the
saved-text `fingerprint` alongside a raw UTF-8 markdown body from disk or Rust
cache. The fingerprint is the exact editor saved-text reference
(`length:fnv1aHex:sample` over UTF-16 code units with the bounded head/mid/tail
sample and whole-text rule for `<=128` units) computed once while the Rust core
owns the bytes; the JS implementation remains the reference for save-side
revalidation and fallback when a payload lacks the field. The Rust note cache
stores `rev` and `fingerprint` with the cached body so cache hits return them
without rehashing MD5 or the fingerprint, and invalidates on file changes. The
cache read path returns `Arc<str>`/bytes so the body is written without an owned
`String` clone and without JSON escaping/parsing. Invalid UTF-8 or file errors
are coded errors, not silent replacement. `open_note`/`open_note_with_rev`
remain JSON queries for small non-editor callers with unchanged behavior.

### Columnar `VaultTreeIndex`

`app.vault` owns one tree read model decoded directly from BTRE v4 bytes into a
versioned columnar snapshot:

- typed columns (`flags`, `depth`, `childCount`, `mtime`, `ctime`), decoded
  string columns with one shared `TextDecoder`, O(1) path lookup;
- link-key lookup stores row index and rank in separate representations and
  never sorts packed integers;
- ancestor-stack visibility matches existing visual filtering and is cached by
  `(treeVersion, openFoldersVersion, sortOrder)`;
- Rust owns tree sorting; `openFolders` and sort order are outside the index;
- metadata updates are copy-on-write, produce a new version snapshot, and
  notify through the tree signal; previous index is retained on malformed
  decode;
- a `toFlatNodes()` compatibility adapter may serve migrating consumers during
  migration;
- tests cover malformed/truncated frames, BTRE versions, Unicode/NFC paths,
  duplicate paths/link keys, count mismatch, invalid tags, visibility
  equivalence, and sort-order/revision behavior.

No generic frontend cache layer duplicates Rust caches (ADR-0152).

## Verification

- JS reference `answerDirectRequest` parity against Rust framed responses for
  success, coded errors, unknown/malformed commands, validation, panics, byte
  input, binary-body reads, event frames, epoch transitions, pre-attach replay,
  port replacement, and payload limits.
- Runtime/respawn/vault-switch behavioral probes prove `active-vault` updates,
  Main `indexing-complete`, stale fencing, and exactly one resident vault.
- Packaged 25k-vault benchmarks archive tree decode time/memory, IPC timings,
  TTI, typing, tab switch, and heap attribution before performance claims.
- Stage 3 integration gate (#631, T32) archive:
  [`docs/benchmarks/2026-12-25-stage3-25k/`](../../benchmarks/2026-12-25-stage3-25k/README.md)
  (paired `5445a8dde` vs `6a74156cb` packaged 25k runs; records a trade with
  improved 1.59 MB binary-body reads and painted TTI alongside worsened
  columnar `refreshVaultTree()` decode time/heap delta and `invoke(boot)`
  round-trip, plus the off-workspace XWayland frame-wait caveat on `note-open`/
  `editor-typing`).
