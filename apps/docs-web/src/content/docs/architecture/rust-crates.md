---
title: "Rust Engines and Contracts"
description: "The crate and authority map for Basalt's native Rust engine, from basalt-types contracts to the write lane and search."
section: architecture
archetype: architecture
order: 4
group: "Architecture"
---
The authoritative crate and authority map is in
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md)
§1 and §8; crate-level rules live in
[`docs/conventions/rust.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/rust.md).
This page summarizes the current shape.

## Process and transport

- **Renderer** (Electron Chromium) runs pure imperative TypeScript from
  `apps/desktop/src/renderer/main.ts`, creating one app-lifetime `BasaltHost`.
- **Core** (`apps/desktop/src/core/index.ts`) is an Electron `utilityProcess`
  that loads the N-API addon (`crates/basalt-napi`) and hosts the Rust
  `VaultSession`, write lane, search, graph sessions, `VaultDb`, and
  `WorkspaceDb`. On respawn, Main re-runs `set_vault` and brokers a fresh port;
  in-flight calls settle with `core_restarted`, the new Rust identity is
  adopted, and `vault:reset{reason:"core-respawn"}` is emitted.
- **Main** (`apps/desktop/src/main/`) owns window/lifecycle, host commands
  (dialogs, shell, clipboard, chrome), port brokering, and Core respawn
  supervision (`coreHost.ts`). Main never loads the N-API addon. Its only core
  lifecycle messages are the explicit lightweight channel: `active-vault`
  (path/null) and `indexing-complete` (for trim/bench).
- **Direct v5 wire**
  (`packages/platform/src/directTransport.ts`, `wire/directFrame.ts`): clean
  binary frames with a 32-byte header — magic `"BAST"`, version 5, kind
  (`Request`/`Response`/`Error`/`Event`), flags, request id, `coreInstanceId`,
  `vaultEpoch`, JSON and binary lengths — followed by JSON and optional raw
  binary payload. Rust owns framing, dispatch, argument parsing, typed
  `CodedError` envelopes, and response framing; Core is a byte forwarder. The
  TypeScript decoder and reference dispatcher remain only as a test oracle and
  minimal addon-failure fallback. Every Rust-origin renderer event travels as a
  framed v5 `Event` carrying `(coreInstanceId, vaultEpoch)`, including indexing
  events.

## Crates and bindings

- **`crates/basalt-napi`** is the only host binding and command router: it
  owns `AppState`, boot lanes, session swap, watchers, indexing, workspace and
  config persistence, plugin ports, command handlers, and v5 framing/dispatch.
  `ipc/manifest.rs` generates the query, bulk, binary-body, byte-input, and
  host endpoint tables, runtime error codes, and settings schema into
  `packages/platform/src/generated/`. `commands/router.rs` dispatches under
  panic isolation and returns typed coded errors. Host commands are TS-owned
  (`packages/platform/src/hostEndpoints.ts`, main's `rpc/hostAdapter.ts`).
- **Domain crates** under `crates/` are host-free libraries (not all pure
  compute: `basalt-vault` owns `VaultDb` and the watcher, `basalt-search` owns
  Tantivy and Nucleo I/O):
  - leaf contracts: `basalt-types` (including `link_key` and the asset format
    table); parsing: `basalt-parser`;
  - format crates: `basalt-canvas`, `basalt-drawing`, `basalt-kanban`,
    `basalt-calendar`, `basalt-doc-text`;
  - engines: `basalt-vault`, `basalt-search`, `basalt-tables`,
    `basalt-bases`, `basalt-folder-view`, `basalt-mutate`,
    `basalt-onboarding`, `basalt-paste`, `basalt-media`, `basalt-task`,
    `basalt-graph`.
- **Plugins:** `apps/plugins/host` (wasmtime, epoch interruption, per-store
  memory limits) and `apps/plugins/sdk` share only the WIT contract in
  `apps/plugins/sdk/wit/plugin.wit`. Plugin app-facing ports are in
  `crates/basalt-napi/src/core/plugins/ports/`; plugin files and per-plugin
  `data.json` live under `<vault>/.basalt/plugins/<id>/`.
- **WASM:** the only remaining compiled WASM artifact is frontmatter WASM
  (`crates/basalt-wasm/frontmatter-wasm`). Graph layout runs natively in the
  core graph session (ADR-0148), not in a browser/WASM worker.

## Session, writes, and persistence

- **Truth and stores.** User notes and assets on disk are the ultimate source
  of truth. Rust's `VaultSession` owns the authoritative in-memory vault index,
  search state, both databases, watcher, change publisher, and body cache;
  swaps are atomic and generation-guarded via `GenerationSource` /
  `GenerationToken`. Revisions include `note_revision`, `link_revision`,
  `asset_revision`, `data_revision`, `body_revision`, and `graph_tree_revision`.
- **Persistence tiers.** redb `WorkspaceDb` at `.basalt/workspace.redb` is the
  authoritative per-vault store for workspace snapshot v5/recovery, named
  workspaces, `vault_settings`, bookmarks, file/folder view state, snippets,
  tag records, onboarding, and theme bundle. App bootstrap lives in
  `config.json`. `VaultDb` and the Tantivy/Nucleo search index are disposable
  derived caches in the app-cache directory; corruption rebuilds them. Legacy
  vault JSON is compatibility import/export only.
- **Write lane.** `core/write_lane.rs` owns `commit`, `commit_batch`,
  `commit_delete`, and `commit_rename`: canonical path/containment checks,
  sorted per-path locks, CAS validation, self-write markers, atomic temp
  write/rollback, and the ordered tail (vault index + `VaultDb` transaction,
  search update, recovery capture, body cache/revision, Base notification).
  Every first-party and plugin note mutation routes through the lane; raw
  `std::fs::{write, remove_file, rename}` on vault note paths is banned outside
  `write_lane.rs`/`write_choke.rs` and checked by `check-rust-write-lane.mjs`.
- **Search, graph, and events.** `SearchState` flushes pending work before a
  query, commits idle work (~10 s, 2 s flusher), and fences superseded queries
  with per-channel tickets; search is vault-scoped and resets on switch. Graph
  sessions are owned by `VaultSession` plus the renderer vault service, closed
  on leaf close, and cleared on vault switch/cancel. `ChangePublisher` coalesces
  committed changes (16 ms, capped, revision at flush, stale generations
  dropped); self-writes suppress watcher re-emits and watcher errors trigger a
  single-flight resync. Core keeps a bounded pre-attach event buffer (64 frames)
  with latest-stage replay and overflow reset; the renderer has one event
  ingress (`shared/app/eventIngress.ts`).
- **Tree and binary bodies.** `get_vault_tree` returns BTRE tree bytes that the
  renderer decodes directly into the versioned columnar `VaultTreeIndex`.
  `open_note_bundle` is a generated binary-body endpoint carrying metadata JSON
  plus raw UTF-8 body bytes from disk or cache with coded errors for invalid
  UTF-8 and file failures; `open_note`/`open_note_with_rev` stay JSON for small
  callers.

## Generated contracts

Never hand-edit generated files:

- Rust `manifest.rs` plus `export_bindings` generates the TypeScript endpoint
  tables, runtime `ErrorCode` set, binary-body response kind, and endpoint
  contracts under `packages/platform/src/generated/`.
- Rust `SettingsSchema` generates `settings-schema.generated.ts`; every key has
  an explicit app/vault scope and canonical default with no wildcard fallback.
- `crates/basalt-types/src/asset_format.rs` generates
  `packages/utils/src/asset-formats.generated.ts`.
- Theme tokens build generates the Rust host surface table
  (`crates/basalt-napi/src/core/theme_surfaces_generated.rs`) and
  `packages/ui/src/styles/globals.css`.

See [Architecture Overview](/docs/architecture/layers) for renderer ownership and
[Workbench Lexicon](/docs/architecture/lexicon) for term definitions.

