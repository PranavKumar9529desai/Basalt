# Rust Backend Architecture

> Lazy reference for [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §8. Rust coding
> rules live in [`docs/conventions/rust.md`](../conventions/rust.md).

- `crates/basalt-napi` is the only host binding/command router: process
  `AppState`, boot lanes, session swap, watchers, indexing, workspace/config
  persistence, plugin ports, handlers, v5 framing/dispatch.
- Domain crates are host-free libraries (not all pure compute: `basalt-vault`
  owns `VaultDb`/watcher, `basalt-search` owns Tantivy I/O). Leaf contract types:
  `basalt-types`; parsing: `basalt-parser`; format crates: `basalt-canvas`,
  `basalt-drawing`, `basalt-kanban`, `basalt-calendar`, `basalt-doc-text`;
  engines: `basalt-vault`, `basalt-search`, `basalt-tables`, `basalt-bases`,
  `basalt-folder-view`, `basalt-mutate`, `basalt-onboarding`, `basalt-paste`,
  `basalt-media`, `basalt-task`, `basalt-graph`. `basalt-types` owns the
  versioned frontmatter blob (pool, borrowed sink/markers, private wire tags and
  kind visitor), canonical link-key normalization, and shared value/date
  helpers. Plugins: `apps/plugins/host` + `apps/plugins/sdk` (shared WIT only).
  Remaining WASM artifact: `crates/basalt-wasm/frontmatter-wasm`; graph layout
  is native core session work (ADR-0148, Rust `basalt-graph` classic/Morton
  ForceAtlas2 + SIMD), not a WASM worker.
- **Commands:** `basalt-napi/src/ipc/manifest.rs` generates query, bulk/binary,
  byte-input, host endpoint tables, error-code sets, binary-body response kind,
  and settings schema. `commands/router.rs` dispatches panic-isolated and
  returns typed coded errors. `CODED_ENDPOINTS` twins, legacy string-matched
  errors, and hand-maintained TS binary/byte/error sets are deleted. Host
  commands are TS-owned (`hostEndpoints.ts`, main `hostAdapter.ts`).
- **Session/fencing:** `AppState` holds `RwLock<Option<Arc<VaultSession>>>`;
  `VaultSession` owns index (packed note arenas, string arena, frontmatter
  pool, lazy link-key index), search, databases, folder-watched watcher, change
  publisher, body cache; swap is atomic/generation-guarded. Rust `GenerationSource`/
  `GenerationToken` rejects stale async/cache installs; revisions include
  `VaultGraphRevision` (`note_revision`, `link_revision`, `asset_revision`),
  `data_revision`, `body_revision`, `graph_tree_revision`. v5 identity is
  Rust-owned `(coreInstanceId, vaultEpoch)` with handshake/stale rejection/port-
  replacement adoption; every event carries the pair including indexing. Boot
  stage (`Booting|Ready|Empty`) is generation-guarded; warm boot hydrates
  `VaultDb`, publishes tree, then Ready; cold boot indexes fused; UI settled
  state is `indexing-complete`.
- **Writes:** `core/write_lane.rs` owns `commit`, `commit_batch`,
  `commit_delete`, `commit_rename` (canonical path/containment, sorted per-path
  locks, CAS validation, self-write markers, atomic temp write/rollback,
  ordered tail: vault + `VaultDb` transaction, search update, recovery capture,
  body cache/revision, Base notification). Every first-party/plugin note
  mutation routes through the lane; raw `std::fs::{write,remove_file,rename}` on
  vault note paths is banned outside `write_lane.rs`/`write_choke.rs`.
- **Search/graph/events:** `SearchState` owns the full-text index and flushes
  pending before query, idle commit ~10s/flusher 2s; cold indexing uses bulk
  ingest (deferred segment merge, one final commit); `SearchUpdate::{Raw,Prepared}`;
  per-channel tickets fence superseded queries; search is vault-scoped with
  reset; quick-switcher candidates derive from the vault index, not a stored
  filename index. Graph sessions are owned by Rust `VaultSession` + renderer
  vault service, closed on leaf close and cleared on vault cancel/switch. The
  watcher registers visible folders non-recursively and re-registers new ones.
  Bounded event queue + `ChangePublisher` coalesces (16ms, capped, revision at
  flush, stale dropped);
  self-writes suppress watcher re-emits; watcher errors single-flight resync;
  bulk loaders suspend app-origin recording. Pre-attach event buffer (64 frames)
  + latest stage replay + overflow reset; Core never parses hot event/response
  payloads.
- **Tree/wire:** `get_vault_tree` returns BTRE v4 bytes; renderer decodes
  directly into versioned columnar `VaultTreeIndex` (typed columns, O(1) path
  lookup, ancestor-stack visibility, separate link-key row/rank, Rust-owned
  sorting, copy-on-write metadata updates + version/signal, previous-index
  retention on malformed decode, `toFlatNodes()` migration adapter).
  `open_note_bundle` is a generated binary-body endpoint (metadata JSON + raw
  UTF-8 from disk/cache via `Arc<str>`/bytes; coded errors for invalid UTF-8/
  file errors); `open_note`/`open_note_with_rev` stay JSON for small callers.
- **Shared helpers:** search all crates before adding a Rust helper; shared
  utilities live in the leaf crate (`basalt-types`: frontmatter wire codec and
  visitor, link-key normalizer, ISO date check; parser helpers in
  `basalt-parser`). `basalt-bases` splits query projection/pushdown/eval,
  results, search, source, tasks, and session lifecycle into `query/` modules;
  note property mutation lives only in `basalt-mutate`; `basalt-napi` calls it
  directly and `basalt-bases` keeps no mutator re-export. Query `Vault` intent
  methods; never reach into private arena/metadata internals from `commands/`.
