# 06 — Independent Review Revision Checklist

> **Status:** All blocking findings resolved in spec #599 and ADR-0149–0153;
> this document is a **revision checklist for implementation tickets**, not a
> competing roadmap. Provenance: started by independent reviewer (Carbon),
> completed on DeepSeek V4.1 Flash against the live repository. The locked
> direction (100% vanilla TS + `Signal<T>`, no SolidJS, React quarantined to one
> escape root/vendor islands) is unchanged; findings tightened boundaries and
> sequencing.

## Blocking Findings — Resolution Checklist

| # | Finding | Resolution / where recorded | Ticket/stage |
| --- | --- | --- | --- |
| 1.1 | Pure-looking leaf packages transitively import React; preview chunks prefetched 50ms after boot | Stage 1(a): pure entries in `utils`/`commands`/`keybindings`/`ui`/`views`, pure `@workspace/icons`, remove preview prefetch, eager-chunk zero-React build gate. ADR-0150/0151. Review "new Stage 0" is folded into Stage 1, not a separate stage. | Stage 1 |
| 1.2 | Stage 2 deletes `ViewServices`/`PickerServices`/`Overlays.tsx` while ~114 files still use them | Stage 2 keeps one typed, allowlisted `LegacyViewBridge` + imperative lazy `OverlayHost` + single React escape root with deletion ledger and Stage 4 absent-module test. Views package temporary. ADR-0149/0151. | Stage 2/4 |
| 1.3 | `packages/app-api` was not acyclic/heavy-free | `app-api` is pure contract package + pure domain classes; forbidden imports enumerated and mechanically checked; clients stay in shared wiring; concrete workspaces/commands/keymap are interfaces/factories. ADR-0149/0150. | Stage 1(c) |
| 1.4 | Wire plan loses `active-vault` and Main `indexing-complete` | Explicit lightweight Main lifecycle channel (`active-vault` on boot/set_vault/clear/close/reset + `indexing-complete`); no Core/Main response snooping or hot-event JSON parsing; respawn ordering defined. ADR-0153. | Stage 3 |
| 1.5 | Direct-port events need transport/event/fencing work | Full v5 event frame kind, `DirectTransport` event subscription, `eventIngress` migration, bounded pre-attach buffer/latest-stage replay/overflow reset, replaceable `activePort`, FIFO ordering, transport fakes parity tests. ADR-0153. | Stage 3 |
| 1.6 | Unified `SessionEpoch` under-specified/conflicting | Rust-owned `(coreInstanceId, vaultEpoch)` handshake; request expected/response current; `set_vault` transition; stale rejection; port replacement settles `core_restarted` and adopts new core id; all events carry pair incl indexing. ADR-0153. | Stage 3 |
| 1.7 | Binary `open_note_bundle` incompatible with generated query path | Generated binary-body response kind + transport support; metadata JSON + raw UTF-8 from disk/cache via `Arc<str>` bytes, no owned clone; coded errors for invalid UTF-8/file; small callers keep JSON `open_note*`. ADR-0153. | Stage 3 |
| 1.8 | Columnar `VaultTreeIndex` correctness/semantics gaps | Versioned read model, direct BTRE v4 decode, ancestor-stack visibility matching filter, cached visible rows, separate row/rank never packed-sorted, Rust-owned sorting, copy-on-write metadata + version/signal, previous-index retention, `toFlatNodes` adapter, fuzz/property tests. ADR-0153. | Stage 3 |
| 1.9 | Vendor islands mounting/reparent/modals/agent under-specified | One shared host-owned React escape root keyed by stable leaf hosts; hoist modals/pickers/conflict banners/context menus to `OverlayHost`; vendor props injected by host; lazy previews; documented vendor agent coverage limits. ADR-0151. | Stage 2/4 |
| 1.10 | Reactivity/`vanilla-primitive` hazards | One signal core in `@workspace/utils` with documented semantics; DOM bindings in UI; fix attribute merge/class/style, single renderer adapter incl dialogs, segmented item updates, dialog cleanup; `@ui-sdk/web` spike go/no-go; core agent export; `.agent.test.ts` parity. ADR-0151. | Stage 1(b)/2/4 |
| 1.11 | Remaining single-source authority gaps | Added to plan doc 01 and split across owning services: bookmarks redb service, tag records, preview/embed/transclusion caches deleted, WASM host runtime, vault-scoped search/graph services, recovery/overlay reset on switch, host clipboard/DnD, appearance/zoom/window, plugin/editor globals, one `HostDevBridge`; write-lane delete/rename + tests; settings parity generated. ADR-0149/0152/0153. | Stage 1/2/3 |

## High-Leverage Improvements — Adopted

- Pure leaf packages + eager zero-React build assertion are Stage 1(a)
  prerequisites for later "zero React on boot" claims (ADR-0150).
- `@workspace/app-api` is a strict contract gate with package-graph tests, not
  a bucket of classes; typed capabilities injected into views/controllers
  replace the service locator (ADR-0149/0150).
- v5 wire implemented in two mergeable slices inside Stage 3: framing/
  lifecycle/epoch handshake first, then event frames/binary bundle/columnar
  decoder; each gets behavioral probes and contract tests (ADR-0153).
- `VaultTreeIndex` is a versioned read model with immutable snapshots and
  copy-on-write metadata (ADR-0153).
- UI kit is proof-driven: fix signal/DOM/primitive foundations, port one
  Settings Appearance section + one Bases table/filter slice, measure/agent-
  test, then bulk migrate (ADR-0151).
- Vendor islands use one shared React escape root, host-owned overlay layer, no
  boot prefetch, honest agent coverage (ADR-0151).
- Dev/bench/agent globals centralized in `HostDevBridge`; benchmark hooks are
  dev/bench gated; production APIs live on `BasaltHost` (ADR-0149/0151).
- Presentation/overlay state has explicit host ownership; vault data is
  pull-on-read; local view state stays local (ADR-0149/0151).

## Scope Cuts / Anti-Over-Engineering — Adopted

- Tier 3 migrations are gated by the proof slice; no big-bang 14.3k LOC rewrite
  in one change (Stage 4 roadmap).
- No generic reactive framework: tiny fixed signal + DOM binding API; lint/
  review reject ad-hoc whole-DOM rebuild patterns in dense views.
- Rust handlers may still serialize through `serde_json::Value` in the first
  framing slice; claim "zero-parse Core", not "zero Rust serialization".
- Ephemeral UI state stays view/controller-local; not every store becomes an
  `AppHub` domain.
- One `LegacyViewBridge`/`OverlayHost`, never many interim globals; absent-
  module tests enforce deletion.
- `@ui-sdk/core/renderer` remains pinned and thin; `@ui-sdk/web` is evaluated
  before expanding wrappers.
- `packages/views` is split (preview UI moves out) before deletion; `app-api`
  never imports it.

## Verification Additions — Required

The following are required acceptance probes recorded in the ticket/roadmap:

- Boot graph: production build entry/eager chunks contain zero React; booting
  markdown + file explorer requests no vendor React chunk; TTI report compared.
- Vault switch/respawn: dirty abort/timeout, old-epoch rejection, new
  `coreInstanceId` adoption, `active-vault` mirror update, Main
  `indexing-complete` trim/bench marker, pre-attach replay, HMR port replacement.
- Settings: Rust test enumerates every key explicit scope/default; generated TS
  clean-diff; previously mismatched keys land at correct tier on reopen.
- Documents: markdown + canvas/kanban/drawing/calendar lease CAS save, external
  conflict, switch with recovery modal open, cache invalidation, bookmark/tag
  reset.
- Wire: JS-reference vs Rust v5 framing parity for success/errors/unknown/
  malformed/panics/byte input/binary body/events/epoch transitions/replay/port
  replacement/payload limits; 25k tree decode memory/time and visibility/link-
  key equivalence.
- UI: primitive attribute merge/portal cleanup/segmented updates/agent parity;
  vendor reparent test with two vendor leaves; proof-slice focus/keyboard/a11y/
  bundle/frame timing.
- Lint: gates fail on injected fixtures; suppression ledger shrinks; app-api
  forbidden imports, `window.__basalt*` confinement, file-level disables banned
  in runtime layers.

## Preserved Strengths

The review confirmed these existing plan parts stand: the 5 active authority
bugs and document split diagnosis; pure-TS `BasaltHost`/`VaultRuntime`; two-
entrypoint feature contract; generated contracts; direct-port events; binary
note bodies; columnar tree; and locked D1–D3 choices.
