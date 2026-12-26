# 05 — Mechanical Enforcement Matrix & Four-Stage Execution Roadmap

> Documentation alone never holds an architecture across agent sessions. Each
> locked rule must be enforced by `bun run lint`, typecheck, Rust tests, or the
> production build, with no silent escape hatches. Gates land incrementally
> with each stage under a suppression ratchet.

## 1. Enforcement Blind Spots (Stage 1 Fixed; Stage 2–4 Remaining)

1. ~~53 `no-deep-feature-imports` suppressions~~ — **Fixed in Stage 1**
   (`check-feature-entrypoints.mjs` in `bun run lint`, 0 suppressions).
2. ~~`check-suppressions.mjs` checks only a reason string; no ratchet, no ban on
   file-level disables in runtime layers.~~ — **Fixed in Stage 1**
   (`suppressions.ledger.json` shrink-only ratchet + runtime-layer file-level
   disable ban).
3. No `useEffect` ban in `shared/`/`app-shell/`; `react/set-state-in-effect`
   turned off.
4. ~~No ban on module-level mutable singletons.~~ — **Fixed**: G2 `basalt/no-module-mutable-singleton` is implemented and wired across non-test `apps/desktop/src/renderer/{app-shell,shared,features}/**` and `packages/{app-api,utils,platform,commands,keybindings,icons,ui}/src`; detects top-level `let`/`var`, mutable containers/factories, unfrozen object/array initializers, class static mutable fields, module-load mutations/calls/loops, `Object.assign/fromEntries/create`, freeze-wrapped factory calls/`Object.fromEntries`/method results, unfrozen `.map(...)`/method-result arrays, and allowlisted symbols initialized to fresh mutable state (symbol allowlist accepts only null-initialized owner refs). Frozen/`as const`/`Readonly` immutable literals pass; `Readonly*` does not exempt `new Map()/new Set()`. Narrow documented symbol/file allowlists carry reasons for consolidated single-owner refs and dev/bench instrumentation, with disposal/reset tests.
5. No Zustand/store-placement/cardinality enforcement.
6. `no-mirror-store-fields` checks only four hardcoded names.
7. `no-direct-vault-reads` checks only six literal `invoke()` strings.
8. ~~Exported rule completeness is unverified (`no-adhoc-font-size` missing from
   `.oxlintrc.json`).~~ — **Fixed**: `basalt/no-adhoc-font-size` is wired into
   `.oxlintrc.json` (errors; generated-contract files exempted as non-CSS).
9. Eager-chunk React ban and `window.__basalt*` confinement remain;
   `check:app-api-deps`, `check-pure-leaf-graph.mjs`,
   `check-settings-contract.mjs`, `check:settings-schema`,
   `check:settings-migration`, and `check-rust-write-lane.mjs` landed in
   Stage 1.

## 2. Final Mechanical Gates

| # | Gate | Enforces |
| --- | --- | --- |
| G1 | `basalt/no-react-in-runtime-layers` | No React/JSX/`useEffect` in `main.ts`, host, `packages/app-api`, `shared`, `app-shell` runtime/chrome, `features/*/runtime.ts`; extended at Stage 4 to all first-party code outside the vendor-island/escape-root allowlist. |
| G2 | `basalt/no-module-mutable-singleton` | **Active.** Scans non-test `apps/desktop/src/renderer/{app-shell,shared,features}/**` and `packages/{app-api,utils,platform,commands,keybindings,icons,ui}/src` (single `main.ts`/`earlyIpc.ts` bootstrap and generated/test files exempt); excluded heavy packages (`packages/editor`, `packages/theme`, etc.) remain outside G2. Rejects top-level mutable `let`/`var`, `Map`/`Set`/Emitter/store/factory singletons, unfrozen object/array initializers, class static mutable fields, module-load mutation/call/loop statements, `Object.assign/fromEntries/create`, freeze-wrapped factory calls/`Object.fromEntries`/method results, unfrozen `.map(...)` or other method calls returning fresh mutable arrays/records, and allowlisted symbols initialized to fresh mutable state (symbol allowlist accepts only null-initialized owner refs). Immutable frozen literals/`as const`/`Readonly` literals pass, while `Readonly*` never exempts `new Map()/new Set()`. Whole-file allowlists are limited to documented owner refs/dev-bench instrumentation; narrow symbol allowlists (host/vault owner refs only) carry reasons and disposal/reset coverage; dev/bench globals only through `HostDevBridge`. |
| G3 | Two-entrypoint import rule + suppression ratchet | Only `features/<f>/{types.ts,runtime.ts,index.ts}` from outside; runtime React/heavy-vendor-free; lazy UI barrel has no runtime re-exports; file-level disables banned in runtime layers; shrink-only suppression ledger; target zero `no-deep-feature-imports`. |
| G4 | Package graph check | `app-api` forbidden edges; allowed downward edges acyclic; pure leaf package entries (`utils`, `commands`, `keybindings`, `icons`, `ui` main barrel) have no transitive React/heavy imports. |
| G5 | Eager-chunk zero-React build assertion | Production entry/eager chunks contain no React/React DOM/scheduler/`@ui-sdk/react`; only allowlisted lazy vendor chunks may contain React. Active from Stage 1 completion; final first-party React ban landed in Stage 4 (`check-ui-contract.mjs`, `check-package-dependencies.mjs`). |
| G6 | Generated-contract clean-diff | Rust-sourced `endpoint-table.ts` (query/bulk/byte/host), `error-codes.ts`, `settings-schema.generated.ts`, binary-body response kind reproduce cleanly in lint; exhaustive Rust settings-scope test bans wildcard defaults. |
| G7 | Manifest/registry/write-lane checks | Unfiltered `commands.json` 1:1 validation with duplicate manifest-ID rejection (`packages/commands/src/validation.ts` + `scripts/checks/gen-command-ids.ts`); view descriptors own all metadata (no dock/ribbon/NON_NAVIGATION duplicates via `basalt/no-duplicate-view-metadata`); absent-module checks for every deleted legacy owner; `check-rust-write-lane.mjs` bans raw `std::fs::{write,remove_file,rename}` on vault note paths outside `write_lane.rs`/`write_choke.rs` (13 documented legacy exceptions). `DocumentAuthority` owns renderer open-document leases/dirty/CAS/flush, but no mechanical gate restricts raw `save_note`/`write_note` endpoint callers to it (callers exist outside it); the enforced write boundary is the Rust write lane/raw-fs gate. |
| G8 | Docs/agent/rule completeness | `check-context-docs` checks AGENTS/CONVENTIONS byte/line budgets, relative links/anchors, cited `bun run` scripts, cited `basalt/*` rule names, and duplicate ADR prefixes; `check:ui-docs` verifies legacy `.tsx` adapter docs/README rows and rejects stale docs (currently zero adapters; it does not check `packages/ui/README.md` or vanilla mounts); bounded `vanilla-primitive.agent.test.ts` parity tests cover all 13 current `mountVanilla*` controls (snapshot/act, including tooltip) and feature `.agent.test.ts` suites cover migrated surfaces, without a blanket mechanical mount-to-test gate; `check-runtime-globals.mjs` confines `window.__basalt*`/`globalThis.__basalt*` to `HostDevBridge`, the one early-IPC handoff, TTI marks, and the dev graph parity harness. |

Enforcement lands incrementally with each stage: no new bypasses, file-level
disables banned in runtime layers, eager zero-React gate from Stage 1
completion, final first-party React ban in Stage 4, and G2 module-singleton
enforcement in the module-store cleanup/remediation change.

## 3. Four-Stage Execution Roadmap

Review prerequisites are folded into these four stages; there is no separate
Stage 0. Every stage deletes replaced runtime paths in the same change; only
persisted-data migrations and the bounded Stage 2 legacy bridge survive to
their deletion points. Each stage touching boot, wire, tree, or views requires
packaged 25k-vault before/after evidence.

### Stage 1 — Single-Source Authorities, Package Purity & App Contract

Lands as separately mergeable units in order:

- **(a) Leaf-package purity:** split pure entries in `utils`/`commands`/
  `keybindings`/`ui`/`views`; extract pure `@workspace/icons` with React `Icon`
  moved out; remove boot preview prefetch; add pure-leaf/package graph gate and
  eager-chunk React build assertion.
- **(b) Authoritative Rust contracts:** generated Rust `SettingsSchema` +
  lossless scope migration; write-lane `commit_delete`/`commit_rename` with all
  plugin note mutations routed through it; bookmarks redb table + one-time
  legacy import (no dual writeback).
- **(c) Contracts & feature shape:** create pure `@workspace/app-api`; split
  features into `runtime.ts` (boot-safe pure descriptor/activation) vs lazy
  `index.ts`; mark `@workspace/views` temporary with no new consumers; delete
  deep-import suppressions and negative-lookahead feature chunk regexes.
- **(d) Owner consolidation:** `DocumentAuthority` sole Markdown+non-Markdown
  owner (delete `WorkingCopyRegistry`, editor dirty/timers, `markTabDirty`,
  `pendingFileViewStates`, noteIO flight singletons); `ViewStateRegistry` sole
  harvester; vault tree index single read model; unified recents/notices;
  vault-scoped bookmarks/tags/search/graph services; delete generic frontend
  caches/preview caches; host-lifetime WASM runtime; `HostDevBridge`
  consolidation; reset/cleanup tests.

**Verification:** `bun run lint` (now includes `check-pure-leaf-graph.mjs`,
`check-feature-entrypoints.mjs`, `check-rust-write-lane.mjs`,
`check-settings-contract.mjs`, `check:app-api-deps`, and the ratcheted
`check-suppressions.mjs`), `bun run check:settings-schema`,
`bun run check:settings-migration`, `bun run check:types`, `bun run lint:rust`,
desktop typecheck, bounded tests for DocumentAuthority, plugin mutations,
bookmarks import, and workspace/reset lifecycle. Stage 1 integration gate:
#620 (T21).

### Stage 2 — Imperative Host, Shell Chrome & Legacy Bridge

- Implement pure-TS `main.ts` + `BasaltHost` + `VaultRuntime`/`AppHub` (incl.
  settings app/vault overlay, host event bus, command/keybinding factories,
  appearance/zoom/window chrome, overlay/notice/recovery host, clipboard/file
  DnD, WASM, HostDevBridge, single React escape root).
- Delete TanStack Router/React entry/`AppShell`/`WorkspaceHost`/
  `bootstrapSession`/`AppRuntime`/`ViewServices`/`PickerServices`/pending boot/
  route invalidation/StrictMode workaround.
- Introduce native `BasaltView` + `ViewHost` lazy first-visible lifecycle;
  temporary allowlisted `LegacyViewBridge` + imperative lazy `OverlayHost`.
- Port shell chrome and plugin hosts to native vanilla primitives; switch agent
  bridge to `@ui-sdk/core/agent`; record `@ui-sdk/web` spike go/no-go.
- Keep TTI marks, report shape, benchmark hooks, and agent probes stable.
- **Stage 2 integration gate (#626, T27):** `hostVaultLoader.ts` defers
  `AppRuntime`/legacy views/`LegacyViewBridge` off the eager `main.ts` graph;
  `shared/dev/noopDevBridge.ts` removes `__basalt*` literals from stock release
  bundles; `manualChunks.ts` isolates `ui-sdk-core` and `zustand-vendor`;
  `assertCleanEntryPreload` (`apps/desktop/vite/plugins.ts` + `chunkGraph.ts` +
  `chunks.test.ts`) enforces full transitive zero-React eager chunks (G5).

**Verification:** boot, cold/warm vault switch, dirty-flush abort/timeout,
splash↔workspace, boot error recovery, Core respawn, dev HMR,
`agent:doctor` + `ui_snapshot`/`ui_act` parity, TTI comparison.

### Stage 3 — v5 Direct Wire, Direct Events & Columnar Tree

Mergeable slices allowed within the stage:

- **3A framing/lifecycle:** Rust `invoke_framed` byte framing/dispatch/coded
  errors; Core byte forwarder; generated all endpoint/error/settings/binaryBody
  tables; Rust-owned `(coreInstanceId, vaultEpoch)` handshake + fencing; Main
  `active-vault`/`indexing-complete` lifecycle channel; `open_note_bundle`
  binary-body endpoint with `Arc<str>` cache read.
- **3B events/tree:** direct-port event frames with pre-attach buffer/replay/
  overflow reset, replaceable `activePort`, `eventIngress` migration; direct
  BTRE v4 columnar `VaultTreeIndex` with versioned snapshot, ancestor-stack
  visibility, separate row/rank, copy-on-write metadata; no v4 parser.

**Verification:** JS-reference/Rust parity tests, crash-respawn and vault-switch
event-fencing tests, large-note/UTF-8 tests, tree decoder/visibility/unicode/
duplicate tests, packaged 25k benchmark (TTI, typing, tab switch, tree decode/
memory, IPC timing, heap attribution).

- **Stage 3 integration gate (#631, T32):** v5 framed RPC/generated contract
  tables (`76fd7eabd`), unified `(coreInstanceId, vaultEpoch)` fencing and
  direct-port events (`1b8bcc687`, `6d45952b1`), binary-body `open_note_bundle`
  (`ef5e0e6e6`), and direct BTRE v4 columnar `VaultTreeIndex` (`6a74156cb`)
  landed and passed bounded behavioral/contract gates. Paired packaged 25k
  evidence archived in
  [`docs/benchmarks/2026-12-25-stage3-25k/`](../../benchmarks/2026-12-25-stage3-25k/README.md)
  records a **trade** (`open_note_bundle` 1.59 MB binary-body and painted TTI
  improved; columnar `refreshVaultTree()` decode time/retained heap delta and
  `invoke(boot)` round-trip regressed — tracked for Stage 4 follow-up).

### Stage 4 — All First-Party Views Off React, Vendor Quarantine & Final Lock-In

1. Port Tier 2 hot views (`empty`, `file-explorer`, `markdown` host, `graph`
   host, `calendar` over `@fullcalendar/core`) to native `BasaltView`; boot
   loads zero React.
2. Fix/expand `vanilla-primitive` controls + DOM binding kit with
   `.agent.test.ts` parity and element/focus cleanup.
3. Migrate Tier 3 views after the Settings Appearance + Bases table/filter proof
   slice (focus, cleanup, keyboard/a11y, agent parity, bundle, frame timing).
   Retire Zustand, `@fullcalendar/react`, and `@ui-sdk/react` from first-party
   features. Delete `@workspace/views`, `LegacyViewBridge`, `OverlayHost` React
   bridge, and remaining React escapes except quarantined Excalidraw/XYFlow
   vendor islands under the shared escape root.
4. Land final gates: first-party React ban outside vendor allowlist
   (`check-ui-contract.mjs`), package-dependency ban
   (`check-package-dependencies.mjs`), absent-module checks (20 deleted legacy
   paths), docs/ADRs updated with current truth. Verify full lint with zero
   runtime-layer suppressions, clean entry preload, packaged 25k
   TTI/typing/tab/tree/IPC/heap evidence archived on frozen final main
   (`820401fef`) in
   [`docs/benchmarks/2026-12-26-final-main-post-remediation-25k/`](../../benchmarks/2026-12-26-final-main-post-remediation-25k/README.md)
   [measured]: packaged 25k evidence vs previous frozen-main archive (`2de6c5926`)
   records a **trade** — `editor-typing` dispatch p95 improved on 7/9 rows with 0
   timeouts in both runs, but structural typing cost worsened on 8/45 metric cells
   (ranges/key 3/9 rows, docBytes/key 4/9 rows, builds/key 1/9 row), TTI is mixed
   (webview 680.40–1020.80 ms; r1 hidden-workspace 474.0 ms frame1 wait), tree IPC
   mean/p50/p95, `open_note_bundle` 1.59 MB mean/p50/p95, and
   `refreshVaultTree()` mean/p50/p95 are worse, post-GC heap before/after is
   slightly lower (29.11/31.65 vs 29.17–29.18/31.70–31.71 MiB) with marginally
   larger post-refresh delta (+2.537 vs +2.529–2.533 MiB), and paired
   `note-open`/`warm-switch` ranges worsened (r1 ~2000 ms hidden-window cadence;
   no A/B attribution); the prior frozen-main #661 snapshot remains archived at
   [`docs/benchmarks/2026-12-26-final-main-25k/`](../../benchmarks/2026-12-26-final-main-25k/README.md),
   the pre-remediation Stage 4 snapshot remains archived at
   [`docs/benchmarks/2026-12-26-stage4-final-25k/`](../../benchmarks/2026-12-26-stage4-final-25k/README.md),
   agent surfaces working with documented vendor limits.

## 4. Acceptance Invariants

- Dirty flush aborts switch/quit on remaining dirty documents or timeout with
  no silent discard; one vault resident; clean host lifetime.
- Stale events/replies fenced; vault switch/quit never blanks workspace into a
  boot error; Core respawn recovers.
- Plugin write-lane delete/rename preserves locks/index/recovery/cache/Base
  notifications; plugin unload/crash closes its contribution UI.
- Settings migration, bookmarks import, snapshot v5 migration, and view-state
  persistence are lossless/explicit; native state has one authority.
- Boot into native views loads no React in eager chunks; agent snapshot/act
  covers migrated controls; vendor limits documented.
- Claims without packaged 25k evidence are not accepted.

## 5. Testing Seams

Tests assert external behaviour and observable contracts only (saved bytes/
revisions, active vault/workspace/leaf state, DOM/mounted-view identity, emitted
events, pulled data, agent snapshots/actions, protocol frames, migrations,
timings, memory/session counts, error codes). The primary seam is the running
packaged/agent app through existing agent tools and benchmark harness; lower
seams are the existing platform direct-transport/Rust manifest tests (one
protocol implementation, TS reference only as oracle), runtime/domain suites,
Rust `WorkspaceDb` migration tests, and the production build itself. No new UI
test framework or competing protocol oracle is added.
