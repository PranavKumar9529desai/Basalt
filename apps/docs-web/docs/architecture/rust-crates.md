---
sidebar_position: 4
---

# Rust Engines and Contracts

The authoritative crate/authority map is
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §1/§8–§9; crate-by-crate rules
are in `docs/conventions/rust.md`. This page only summarizes the shape.

## Process and crate shape

- **Renderer** (Electron Chromium) ↔ **core** `utilityProcess` over the direct v4
  `MessagePort`; **main** owns window/lifecycle, host commands, port brokering,
  and core respawn. Main never loads the N-API addon.
- `crates/basalt-napi` is the host binding/command router; it owns `AppState`,
  boot/session/vault switching, watchers, indexing, persistence orchestration,
  plugin ports and endpoint handlers. Commands route through the endpoint
  manifest/router with panic isolation and heavy handlers on the blocking pool.
- Domain crates are **host-free libraries**, not all pure compute:
  `basalt-vault` owns `VaultDb` (redb) + the watcher and `basalt-search` owns
  Tantivy/Nucleo I/O. Leaf contract types live in `basalt-types`; parsing in
  `basalt-parser`; format crates (`basalt-canvas`, `basalt-drawing`,
  `basalt-kanban`, `basalt-calendar`, `basalt-doc-text`) feed the vault; engines
  above include `basalt-search`, `basalt-tables`, `basalt-bases`,
  `basalt-folder-view`, `basalt-mutate`, `basalt-onboarding`, `basalt-paste`,
  `basalt-media`, `basalt-task`, `basalt-graph`.
- `apps/plugins/host` (wasmtime) and `apps/plugins/sdk` share only
  `wit/plugin.wit`; `apps/plugins/template` and examples live beside them.
- Frontmatter WASM is the remaining compiled artifact
  (`crates/basalt-wasm/frontmatter-wasm`); graph layout runs natively in the core
  graph session (ADR-0148), not a browser/WASM worker.

## Data and contracts

- **Source of truth:** user files on disk → in-memory `VaultSession` →
  disposable `VaultDb`/search caches; authoritative per-vault `WorkspaceDb`
  (`.basalt/workspace.redb`) and app `config.json`. See `ARCHITECTURE.md` §7.
- **Generated contracts:** Rust endpoint specs/`ts-rs` export generated TS
  types/tables; `ErrorCode` is generated from Rust; asset format/extension table
  is generated from `basalt-types::asset_format`; never hand-edit generated files.
- **Writes:** document-shaped saves go through `core::write_lane`
  (`commit`/`commit_batch` with CAS, per-path locks, atomic write, ordered tail);
  marker/rollback contract is `core::write_choke`. Do not hand-roll another save
  sequence.
- **Events/session:** `ChangePublisher` coalesces mutations into the single
  renderer ingress topic batch with generation/revision fencing; Rust
  `GenerationSource`/tokens and the TS transport generation fence are distinct
  and both documented in `ARCHITECTURE.md` §8.
