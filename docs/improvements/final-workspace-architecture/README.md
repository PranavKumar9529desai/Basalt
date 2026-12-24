# Final Workspace & Data-Flow Architecture Plan

> **Status:** Locked architecture baseline — ADR freeze complete by ticket #600
> (T01), spec issue #599. Implementation is broken into 49 dependency-ordered
> tickets #600–#648. No implementation ticket lands before its blockers close.
> **Purpose:** Ground-truth specification for Basalt's final end-to-end boot,
> data-flow, single-source authority, wire-protocol, UI-layer, and enforcement
> architecture, written so any human or agent has full context without
> re-surveying the codebase.

## Why This Redesign Exists

Basalt's performance bar is Obsidian parity and beyond (**sub-16 ms typing,
<800 ms TTI, <150 ms search on 25k notes**). Over time the workspace engine
(`features/workspace/`) and Rust backend (`crates/basalt-napi`) became strong,
while the outer shell stayed wrapped in a web-app architecture
(`main.tsx` → TanStack Router → `AppShell.tsx` → `WorkspaceHost.tsx` →
`useLayoutEffect(createAppRuntime)` → `LeafPortalHost`). The hybrid produced
web-app gravity in agent output, fragmented authorities, live correctness bugs,
React leaking into boot-imported packages, avoidable IPC/allocation overhead,
and lint workarounds instead of enforceable boundaries.

**Goal:** Land one canonical, mechanically enforced desktop architecture in the
existing four roadmap stages, fold all review prerequisites into those stages,
and lock it with hard build/lint/codegen gates.

## Target System Overview

```mermaid
flowchart TB
  subgraph Native["Rust + Core utilityProcess"]
    RS["Rust VaultSession · WriteLane · Search · VaultDb · WorkspaceDb"]
    GEN["Generated Contracts<br/>Endpoints · Byte/BinaryCmds · ErrorCodes · SettingsSchema"]
    FRAMER["Rust v5 Direct Framer<br/>(coreInstanceId, vaultEpoch)<br/>RPC Bytes · Binary Body · Event Frames"]
    MAIN["Electron Main<br/>active-vault · indexing-complete lifecycle only"]
    RS --> FRAMER
    GEN --> FRAMER
    FRAMER -->|lifecycle| MAIN
  end

  subgraph Renderer["Renderer — Pure Imperative TypeScript (main.ts)"]
    HOST["BasaltHost (app-lifetime)<br/>transport · app.events · settings app+vault overlay<br/>commands/keymap factories · appearance/zoom/chrome<br/>notices/overlays · clipboard/DnD · WASM · HostDevBridge"]
    PORT["Single DirectTransport (MessagePort v5)<br/>RPC + event frames · pre-attach replay · replaceable activePort"]
    HUB["VaultRuntime / AppHub (vault-lifetime)<br/>vault · columnar tree · documents · viewStates<br/>workspace · views/ViewHost · settings overlay · commands overlay<br/>plugins · search · graph · recents · bookmarks · tags"]
    CHROME["Native Shell Chrome (@ui-sdk/core vanilla-primitive)<br/>Workspace DOM · StatusBar · VaultProfile · LeafHeader · Overlays · Plugin Hosts"]
    VIEWS["ViewHost on leaf.contentEl<br/>All first-party views: pure Vanilla TS + Signal<T><br/>(CodeMirror · WebGL Graph · FileExplorer · Bases · Settings · Kanban · Calendar)<br/>Single host-owned lazy React escape root only for<br/>temporary legacy views/modals + Excalidraw/XYFlow vendor islands"]
    HOST --> PORT
    HOST --> HUB
    HUB --> CHROME
    HUB --> VIEWS
  end

  FRAMER <-->|"v5 direct MessagePort (RPC + events)"| PORT
```

## Document Index (Read in Order)

| Doc | Scope |
| --- | --- |
| [`01-single-source-authorities.md`](./01-single-source-authorities.md) | 11-domain single-source authority audit plus the missing-authority register: every target owner, deleted path, bug, and gate. |
| [`02-imperative-boot-and-apphub.md`](./02-imperative-boot-and-apphub.md) | `BasaltHost`/`VaultRuntime`/`AppHub`, pure `@workspace/app-api`, package topology, two-entrypoint feature contract, vault switch/quit lifecycle, signals. |
| [`03-ipc-wire-and-data-format.md`](./03-ipc-wire-and-data-format.md) | Clean v5 direct wire/framing, Rust-owned `(coreInstanceId, vaultEpoch)`, direct-port events + Main lifecycle channel, generated binary-body `open_note_bundle`, versioned columnar `VaultTreeIndex`, no generic cache. |
| [`04-ui-layer-and-react-exit.md`](./04-ui-layer-and-react-exit.md) | 100% vanilla TS + Signals, native `BasaltView` lifecycle, vanilla primitives, imperative `OverlayHost`, single React escape root, vendor islands, agent coverage, proof slice. |
| [`05-enforcement-and-execution-roadmap.md`](./05-enforcement-and-execution-roadmap.md) | Final mechanical gates and the four-stage dependency-ordered execution roadmap with review prerequisites folded in (no separate Stage 0). |
| [`06-independent-review-and-revisions.md`](./06-independent-review-and-revisions.md) | Revision checklist: every independent-review finding mapped to its resolution in spec #599 / ADR-0149–0153 / implementation ticket. Not a competing roadmap. |

## Locked Architectural Decisions

| # | Decision | Status | Choice | ADR |
| --- | --- | --- | --- | --- |
| **D1** | UI runtime for all first-party code | **Locked** | 100% pure vanilla TS + tiny `Signal<T>` + `@ui-sdk/core` vanilla primitives; no SolidJS; React only in one host-owned lazy escape root for legacy migration and React-only vendor islands (Excalidraw, XYFlow); Calendar native `@fullcalendar/core`. | [ADR-0151](../../adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md) |
| **D2** | Hub reactivity primitive | **Locked** | One pure `Signal`/`computed`/`effect`/`untrack`/`batch` in `@workspace/utils`; DOM bindings in `@workspace/ui`; `app.events` for discrete invalidation; Zustand retired. | [ADR-0151](../../adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md) |
| **D3** | Vanilla primitive adapter strategy | **Locked** | Expand `vanilla-primitive/` over pinned `@ui-sdk/core` with one isolated private-renderer adapter; agent bridge uses `@ui-sdk/core/agent`; `@ui-sdk/web` spike recorded go/no-go. | [ADR-0151](../../adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md) |
| **D4** | Lifetime, contract, wire, persistence | **Locked** | App-lifetime `BasaltHost` + vault-lifetime `VaultRuntime`/`AppHub` + pure `@workspace/app-api`; v5 direct wire with Rust framing/errors and `(coreInstanceId, vaultEpoch)`; redb `WorkspaceDb` canonical vault persistence; Rust `SettingsSchema`; write-lane delete/rename. | [ADR-0149](../../adr/foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0150](../../adr/foundations/0150-feature-runtime-and-package-purity.md), [ADR-0152](../../adr/cache-storage/0152-workspacedb-persistence-authority.md), [ADR-0153](../../adr/vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md) |
| **D5** | Execution order & enforcement | **Locked** | Four existing stages: (1) authorities + package purity + `app-api` + feature contract, (2) imperative host + shell chrome, (3) v5 wire + columnar tree, (4) all first-party views off React + vendor quarantine + final hard gates. Mechanical gates land with each stage under a suppression ratchet; packaged 25k evidence for every boot/wire/tree/view claim. | [`05-enforcement-and-execution-roadmap.md`](./05-enforcement-and-execution-roadmap.md) |

## Supersession Notes

- Supersedes conflicting parts of open specs #584 (in-place single app-lifetime
  runtime) and #582 (React chrome islands), while preserving their verified
  vault-switch safety, lazy first-visible leaf mounting, no-route-reload
  constraint, workspace invalidation contracts, and performance/agent evidence.
- The earlier closed unified-workspace spec remains the baseline for the
  imperative workspace tree.
- Conflicting ADRs carry amendment/supersession banners and point to
  ADR-0149–0153; the review document is now a checklist, not an alternate plan.
