# Wayfinder Map: WASM Plugin System — Route to Implementation

> Canonical planning artifact. Tickets live in `tickets/`.
> Frontier query: open tickets (status: open) with no unresolved `Blocked by` entries, in filename order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

## Destination

Wire the WASM plugin host into the Tauri app: real port implementations (vault, storage, registry, events, editor, search, net), frontend plugin manager, event delivery, so that a WASM plugin's I/O works end-to-end and the pomodoro showcase guest is live. Reaching the end of this map = every app-side port is real, plugin commands appear in the command palette, plugin state is visible in the UI, and event delivery works.

## Notes

- Domain: plugin architecture for a Tauri (Rust) + React desktop Markdown workspace. Solo effort — no shared tracker needed.
- Skills to consult: grilling, domain-modeling, codebase-design (deep modules; interface = everything a caller must know; seam/adapter/leverage vocabulary).
- **Standing decisions — do NOT re-open** (ADR-054 + previous map):
  - `docs/adr/054-wasm-plugin-host.md` — accepted baseline.
  - `docs/research/plugin-systems/plugin-host-architecture.md` — full design.
  - Threading: plugin WASM on tokio blocking tasks, message-passing to Rust main + webview; never on hot paths.
  - Security: capability manifest + WASM mechanical sandbox; no process isolation.
  - Editor: declarative JSON specs; host reconstructs CM6 Extensions; no arbitrary CM6 code in v0.1.0.
  - Event bus: in-memory, live-only, JSON payloads, host-enforced namespacing, host-side subscription cleanup.
  - Marketplace: local ZIP install v1, no hosted registry.
  - Authoring: WASM-only (`wasm32-wasip2`), no JS path.
- **Key seams (from exploration):**
  - All app-side ports live in `apps/tauri/src-tauri/src/core/plugins.rs::build_context` — replace `Noop*` with real adapters.
  - `AppState.vault: Arc<RwLock<Vault>>` is the vault seam; all vault commands lock it.
  - `AppState.search: Arc<RwLock<Option<SearchState>>>` is the search seam.
  - `CommandService.register()` in `packages/commands/src/service.ts` is the command registration seam (needs dynamic metadata path — `registerCommand` rejects ids not in `commands.json`).
  - `viewRegistry.register()` in `packages/views/src/registry.ts` is the view registration seam.
  - No ribbon registry exists today (hardcoded in `Ribbon.tsx`); no status bar component exists.
  - No app-side event bus exists; Tauri `app_handle.emit()` is the model.
  - No HTTP client exists in the Tauri app (needs new dep).
  - `EditorController.modeCompartment` is the CM6 reconfigure seam for plugin extensions.
  - `.basalt/plugins/<id>/data.json` is the storage path (ADR-037 Tier 3).

## Decisions so far

- (2026-09-16, in-session) Destination + architecture designed and resolved through grilling; captured as ADR-054.
- (2026-09-16, T4 resolved) CM6 bridge validated: four declarative spec kinds, sub-ms construction, compartment-compatible.
- (2026-09-16, T6 resolved) Guest SDK proven end-to-end: wit-bindgen + wasm32-wasip2 → real component.
- (2026-09-16, T5 resolved) wasmtime 48 microbenchmarks: warm 10-plugin load 14 ms, cold 470 ms, host-call 1.38 µs.
- (2026-09-16, T1 resolved) Event bus: in-memory, live-only, JSON payloads, host-enforced namespacing, host-side cleanup.
- (2026-09-16, T3 resolved) Marketplace: local ZIP install v1, no hosted registry.
- (2026-09-16, T2 resolved) WASM-only authoring, no JS path.
- (2026-09-17, T13 resolved) Settings contribution: Option (c) for Phase 0 (plugins use `storage::kv` directly); Phase 2 adopts Option (a) manifest-declared settings tabs.
- (2026-09-18, T15 resolved) Clipper showcase: `plugins/examples/clipper` proves `net:http` + `vault:write` end-to-end; URL input via vault note `Clips/_url.txt` (Phase-0 WIT gap: no prompt import — flagged for the next world bump).
- (2026-09-18, T16 resolved) Workspace Views showcase landed: dock view + commands + storage:kv tracker. WIT 0.1.0 register-view is side-dock-only; Main Pane leaves need a future WIT revision.
- (2026-09-18, T17 resolved) Event observer clause of the showcase landed: `plugins/examples/metrics` proves read-only `events::on` reactivity (`vault:modify` + `tick:second`), `events::emit` under the own-id prefix, and the capability boundary (no `vault:write`; host rejects the probe write).
- (2026-09-18, T18 resolved) Security sandbox harness landed: rogue guest (`plugins/harness/rogue`, full + minimal + write builds) + 6 integration tests (`security_harness.rs`). Host hardened: vault/metadata read capability gates, `resolve_vault_path` (absolute/`..`/symlink/dangling-leaf escapes, fails closed without a vault root), per-store `StoreLimits` memory ceiling, trap → `mark_failed` (poisoned instance never reused, contributions detached), `wasm_component_model_map` enabled.
- (2026-09-18, ADR-056 resolved) App-side integration landed in 4 stages (`6d62ae20`…`8a97e9a6`): reactive workbench UI surfaces, shared orchestrator (`shared/usePluginBridge`), 2-way event bus + real `AppMetadataPort`/`AppSearchPort`, declarative CM6 extension runtime (`packages/editor/src/plugin-runtime.ts`) in a dedicated compartment, editor lifecycle events. The editor port is **no longer deferred**.
- (2026-09-18, ADR-057 resolved) Extensible `LeafKind` + `register-leaf` WIT host support + dynamic custom leaf registry + `PluginLeafHost` bridge landed on `main` (track 2 of the three-track plan: surfaces/leaves are registrable, content stays on the single renderer).
- (2026-09-18, Track 1 resolved) Plugin in-note **block widgets**: new `block-widget` extension kind — a plugin claims a free fence info token and the host renders the escaped body in a sanitized template. No WIT/grammar change; built-in tags reserved; ADR-056 §5 amended. Phase 2 (host renderer-by-id, live updates, iframe embeds) parked until a real plugin needs it.
- (2026-09-18, Track 2 resolved) Custom leaf showcase landed: `plugins/examples/leaf-lab` proves `ui::register-leaf` + the `<id>:leaf:<leaf-type>` live-update channel end-to-end (`plugins/host/tests/leaf_lab_guest.rs`, boot snapshot + tick-driven updates + disable detach). Surfaces the exact 0.2.0 gaps, now concrete: (a) **no `ui::open-leaf`** — a plugin cannot open its own main-pane leaf and no core command lists custom leaves; (c) no prompt. A wall-clock import was considered and rejected — guests self-time via WASI clocks, so the snapshot carries no timestamp.
- (2026-09-18, WIT 0.2.0 resolved) World bump landed as a **clean cut**, no dual-version host: `package basalt:plugin@0.2.0` adds `ui::prompt` (120s oneshot, `plugin_ui_prompt_result` frontend command, cancel → `Err`) and ownership-gated `ui::open-leaf` (a plugin opens only its own registered leaf); a prototype `clock` import was dropped before merge (niche, no depth — WASI clocks cover guests). All 8 guest manifests + leaf-lab guest rebuilt at 0.2.0; unversioned manifests now default to 0.1.0 and are rejected with a migration hint. Fixed on the way: `bindgen!`/`generate_plugin!` silently cached the old WIT (cargo never tracked the file) — added `rerun-if-changed` build scripts in the host + SDK and the WIT to the harness stamp hash, bumped the hardcoded `PLUGIN_IFACE`. Full gates green.

## Tickets

| Ticket                                                                                 | Type     | Blocked by | Status     |
| -------------------------------------------------------------------------------------- | -------- | ---------- | ---------- |
| [T7 — Vault + Storage port wiring](tickets/T7-vault-storage-port.md)                   | task     | —          | **closed** |
| [T8 — Frontend plugin module](tickets/T8-frontend-plugin-module.md)                    | task     | —          | **closed** |
| [T9 — Registry adapter + command palette](tickets/T9-registry-command-palette.md)      | task     | T7         | **closed** |
| [T10 — Events port + delivery pass](tickets/T10-events-delivery.md)                    | task     | T7         | **closed** |
| [T11 — NetPort](tickets/T11-net-port.md)                                               | task     | —          | **closed** |
| [T12 — CommunityPluginsSection](tickets/T12-community-plugins-ui.md)                   | task     | T8         | **closed** |
| [T13 — Settings contribution path](tickets/T13-settings-contribution.md)               | grilling | T9         | **closed** |
| [T14 — PluginId newtype](tickets/T14-plugin-id-newtype.md)                             | task     | —          | **closed** |
| [T15 — Web Clipper & Media Note Taker](tickets/T15-web-media-clipper-plugin.md)        | task     | —          | **closed** |
| [T16 — Workspace Views (Side Dock + Main Pane)](tickets/T16-workspace-views-plugin.md) | task     | —          | **closed** |
| [T17 — Word Count event observer](tickets/T17-word-count-events-plugin.md)             | task     | —          | **closed** |
| [T18 — Security sandbox test harness](tickets/T18-security-sandbox-harness.md)         | task     | —          | **closed** |

**Frontier** (unblocked, open): none — T7–T18, Tracks 1–2, and the WIT 0.2.0 world bump all closed (see `docs/CURRENT_WORK.md`). Track 1 Phase 2 stays deliberately parked.

## Not yet specified

- Plugin installer UX (browse/search/install flow) — resolved by T3: local install v1 (`scripts/install-plugin.sh`); browse/install UI lands with the registry phase.
- WIT world versioning policy mechanics — **first bump real (0.1.0 → 0.2.0), policy confirmed on landing**: clean cut, no multi-version host. `discover` rejects stale apiVersions (`0.1.0`) AND unversioned manifests (default 0.1.0) with a migration hint; the SDK/host `rerun-if-changed` wiring guarantees the next bump can't ship a stale world.
- WASM compilation cache — resolved: `wasmtime::Cache::from_file(None)` enabled by default in `PluginConfig::cache_enabled`.
- Manifest/world-version validation (`apiVersion` / `minBasaltVersion`) — resolved: `validate_versions` during discovery checks `minBasaltVersion <= app_version` and `apiVersion == host_api_version` (`0.2.0`), isolating incompatible plugins into `failed`.
- Plugin settings contribution path — resolved by T13: Option (c) for Phase 0 (`storage::kv` Tier-3 persistence directly); Phase 2 adopts Option (a) manifest-declared settings tabs.
- Editor port (CM6 extension bridge) — **landed** (2026-09-18, ADR-056): declarative reconstructor `packages/editor/src/plugin-runtime.ts` + compartment; block-widget kind shipped as Track 1. No longer deferred.
- MetadataPort — **landed** with ADR-056 Stage 3: `AppMetadataPort` backed by `basalt_vault::Vault` (frontmatter, tags, backlinks, outgoing links). No longer deferred.
- SearchPort — **landed** with ADR-056 Stage 3: `AppSearchPort` backed by `basalt_search::SearchState` (Tantivy BM25 + ranked snippets). No longer deferred.
- Editor lifecycle events (active note, cursor move, save) — **landed** with ADR-056 Stage 4.
- Track 2 showcase — **landed** (2026-09-18): `basalt-plugin-leaf-lab` proves `ui::register-leaf` + live updates end-to-end. No longer deferred.
- WIT world bump → 0.2.0 — **landed** (2026-09-18): `ui::prompt` (T15 gap) + ownership-gated main-pane `ui::open-leaf` (T16/ADR-057 gap), clean-cut version bump. A `clock` import was prototyped then dropped before merge (niche, no depth). No longer deferred.
- Track 1 Phase 2 — plugin in-note widget host renderer-by-id, live event-driven widget updates, iframe embeds. **Parked** until a real plugin needs it.

## Out of scope

- Obsidian plugin compatibility layer (ADR-054 non-goal).
- Process-isolated extension host, VS Code model (ADR-054 non-goal).
- Mobile plugin support (ADR-054 non-goal).
- Auto-updates (ADR-054 non-goal; user-initiated by design).
- Plugin-to-plugin direct calls (interop via vault/storage/events only).
