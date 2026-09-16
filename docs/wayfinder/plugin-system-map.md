# Wayfinder Map: WASM Plugin System — Route to Implementation

> Canonical planning artifact. Tickets live in `tickets/`.
> Frontier query: open tickets (status: open) with no unresolved `Blocked by` entries, in filename order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

## Destination

A WASM plugin host for Basalt, locked by ADR-054 (accepted 2026-09-16): wasmtime Component Model, versioned WIT contract (`basalt:plugin@0.1.0`), deep `PluginHost` module (`boot`/`shutdown`/`enable`/`disable`/`plugins`), capability-gated security, CM6 declarative extension bridge, registry integration through ADR-018 (ADR-018 Phase 5 resolved). Reaching the end of this map = every decision still open around that baseline is resolved and Phase 0 implementation can start with no open architectural questions.

## Notes

- Domain: plugin architecture for a Tauri (Rust) + React desktop Markdown workspace. Solo effort — no shared tracker needed.
- Skills to consult: grilling, domain-modeling, codebase-design (deep modules; interface = everything a caller must know; seam/adapter/leverage vocabulary). For benchmark work: ADR-053 kernel + super-large-vault rule (AGENTS.md §6, ≥25k notes).
- **Standing decisions — do NOT re-open** (ADR-054 + architecture doc):
  - `docs/adr/054-wasm-plugin-host.md` — accepted baseline.
  - `docs/research/plugin-systems/plugin-host-architecture.md` — full design (module decomposition, WIT detail, threading flows, risks).
  - Threading: plugin WASM on tokio blocking tasks, message-passing to Rust main + webview; never on hot paths.
  - Security: capability manifest + WASM mechanical sandbox; no process isolation (ruled out).
  - Editor: declarative JSON specs; host reconstructs CM6 Extensions; no arbitrary CM6 code in v0.1.0.
  - Research reports: `docs/research/plugin-systems/` (Obsidian, VS Code, WASM runtimes, competitors, Tauri).

## Decisions so far

- (2026-09-16, in-session) Destination + architecture designed and resolved through grilling; captured as ADR-054. This closed the map's core question — the way is clear to the remaining open tickets below.
- (2026-09-16, T4 resolved) CM6 bridge validated: four declarative spec kinds (decoration/keymap/state-field/view-plugin), sub-ms construction, compartment-compatible. Schema: `{ pluginId, extensions: ExtensionSpec[] }`. Prototype in `packages/editor/src/prototypes/plugin-bridge.ts`.
- (2026-09-16, T6 resolved) Guest SDK proven end-to-end: 48-line Rust sample + `wit-bindgen::generate!` + `cargo build --target wasm32-wasip2` → 80.7 KB real component; wasmtime-48 host drives init/handle-command/deinit with full dispatch-counter assertions. Toolchain needs no cargo-component. Corrected WIT preserved at `docs/research/plugin-systems/wit/plugin.wit` (reserved-keyword fix, `handle-command` export, cross-interface `use`). Host findings recorded in T6; Phase 0 SDK shape = wit-bindgen + helpers.
- (2026-09-16, T5 resolved) wasmtime 48 microbenchmarks: warm 10-plugin load 14 ms (fits < 20 ms warm TTI; load stays off hot path), cold 470 ms one-time, host-call round trip 1.38 µs, epoch interruption free. AOT **recommended, not required** for Phase 0 (2.7× faster load, version-stamped artifacts). Report: `docs/research/plugin-systems/plugin-host-benchmark.md`.
- (2026-09-16, T1 resolved) Plugin↔plugin + plugin↔core communication: **event bus** (`host.events.emit/on`), in-memory, live-only, JSON payloads. Core plugins emit on the same bus (v1 catalog: vault:* file events, workspace:file-open/close, settings:changed). Host-enforced namespacing — core `domain:event`, plugins must use own `plugin-id:event` prefix (prevents spoofing). Host-side subscription cleanup on deinit. No declared API surfaces in v1.
- (2026-09-16, T3 resolved) Marketplace: **local ZIP install v1 + registry designed-but-not-shipped** (no hosted marketplace). Automated sandbox scan only (no human gate — WASM sandbox + capability manifest do the security work). In-app capability summary + network badge. Background check + manual apply (ADR-054 user-initiated). Manifest: `id`/`name`/`version`/`author`/`description`/`homepage`/`fundingUrl?`/`min-basalt-version`/`caps`.
- (2026-09-16, T2 resolved) Plugin authoring: **WASM-only** — authors target `wasm32-wasip2` + `basalt:plugin` WIT world (Rust recommended; any wasm32-wasip2 language works). **No JS authoring path** — Javy/QuickJS rejected (core modules not components, void-void exports, one-shot invocation ≠ stateful lifecycle). AI-assisted Rust authoring makes JS unnecessary. All T1–T6 tickets **closed**.

## Tickets

| Ticket | Type | Blocked by | Status |
|---|---|---|---|
| [T1 - Inter-plugin communication](tickets/T1-inter-plugin-communication.md) | grilling | — | **closed** |
| [T2 - JS plugin authoring path](tickets/T2-js-plugin-authoring.md) | grilling | — | **closed** |
| [T3 - Plugin marketplace scope](tickets/T3-plugin-marketplace-scope.md) | grilling | — | **closed** |
| [T4 - CM6 bridge prototype](tickets/T4-cm6-bridge-prototype.md) | prototype | — | **closed** |
| [T5 - Plugin host performance benchmark](tickets/T5-plugin-host-benchmark.md) | research | — | **closed** |
| [T6 - Guest SDK authoring prototype](tickets/T6-guest-sdk-prototype.md) | prototype | — | **closed** |
**Frontier**: none — all six tickets closed. **Phase 0 slice 1 shipped** (2026-09-16):
canonical WIT now lives at `crates/basalt-plugin-sdk/wit/plugin.wit` (single source
of truth), SDK crate `crates/basalt-plugin-sdk/` with `generate_plugin!()`, showcase
`crates/basalt-plugin-pomodoro/` building to a verified 57 KB WASM component.
**Next:** host crate `crates/basalt-plugin-host/` (ADR-054 §7).

## Not yet specified
- Plugin installer UX (browse/search/install flow) — **resolved by T3**: local install v1, registry designed-not-shipped; browse/install UI lands with the registry phase.
- Plugin signing / safety scorecard — **resolved by T3**: automated sandbox scan + in-app capability summary + network badge; no signing in v1.
- WIT world versioning policy mechanics (deprecation window, multi-version host) — sharpen after Phase 0 when the first world bump is real.
- WASM AOT precompilation during build (`wasmtime compile`, headless) — **resolved by T5**: recommended for Phase 0 (2.7× faster load, version-stamped); compile during install/first-run background pass, JIT fallback.

## Out of scope

- Obsidian plugin compatibility layer (ADR-054 non-goal; returns only if the destination is redrawn).
- Process-isolated extension host, VS Code model (ADR-054 non-goal).
- Mobile plugin support (ADR-054 non-goal; desktop only).
- Auto-updates (ADR-054 non-goal; user-initiated by design — mechanism resolved by T3: background check, manual apply).
- Plugin-to-plugin direct calls (`app.plugins.plugins[id]` pattern; interop via vault/storage/events only — events mechanism resolved by T1: event bus).