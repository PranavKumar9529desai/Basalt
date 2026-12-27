---
sidebar_position: 1
---

# Architecture Overview

Basalt runs a pure imperative TypeScript renderer over a native Rust core. The
authoritative system map lives at the repository root in
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md);
binding rules are in
[`CONVENTIONS.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/CONVENTIONS.md),
vocabulary in
[`GLOSSARY.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/GLOSSARY.md),
and decisions in
[`docs/adr/`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/README.md).

There is one renderer entry (`apps/desktop/src/renderer/main.ts`), state-driven
navigation with no router, and one app shell that composes explicit
registrations rather than hardcoded surface switches.

## Layer map

Dependencies point downward only:

```
packages/    pure leaf packages (utils, theme, platform, commands, keybindings,
             icons), @workspace/app-api (pure contracts + pure domain classes),
             @workspace/ui (non-React primitives and DOM bindings), editor,
             graph, benchmarks
features/    one domain directory per feature: types.ts (type-only), runtime.ts
             (boot-safe pure), index.ts (lazy UI only); no cross-feature imports
shared/      cross-feature imperative wiring behind @workspace/app-api: app hub
             clients, actions, commands, hooks, services, session, agent,
             benchmarks, perf, file-dnd, components, gestures, types
app-shell/   main.ts, BasaltHost and VaultRuntime wiring, imperative chrome,
             overlays, explicit feature/view registrations, vendor escape root
```

- **`packages/`**: `@workspace/utils`, `theme`, `platform`, `commands`,
  `keybindings`, `icons`, and `ui` are pure and React-free. `@workspace/app-api`
  holds only contracts and pure domain classes (`DocumentAuthority`,
  `ViewStateRegistry`, `EventBus`); client implementations stay in `shared/`
  behind its interfaces. `@workspace/ui` provides non-React primitives and DOM
  bindings over `@ui-sdk/core`. `@workspace/views` is deleted.
- **`features/`**: each feature exposes `types.ts` (type-only contracts),
  `runtime.ts` (boot-safe pure descriptors, controllers, registrations with no
  import-time side effects), and `index.ts` (lazy UI views/modals/factories, no
  runtime re-exports). Features never import `shared/`, `app-shell/`, or another
  feature except through type-only `types.ts`; the host registers feature
  runtimes explicitly.
- **`shared/`**: imperative cross-feature wiring behind the `app-api`
  contracts, grouped by concern (`app/`, `actions/`, `commands/`, `hooks/`,
  `services/`, `session/`, `agent/`, `benchmarks/`, `perf/`, `file-dnd/`,
  `components/`, `gestures/`, `types/`). No React in runtime layers and no
  module-level mutable singletons.
- **`app-shell/`**: `main.ts`, `BasaltHost`/`VaultRuntime` wiring, imperative
  chrome and overlay hosts, explicit view and contribution registrations, and
  the single React escape root for vendor islands.

Layering, feature entrypoints, package dependency direction, and React bans are
enforced by checks in `bun run lint` (`check-pure-leaf-graph.mjs`,
`check-feature-entrypoints.mjs`, `check-package-dependencies.mjs`,
`check-ui-contract.mjs`, `check:app-api-deps`).

## Two lifetimes

- **App lifetime — `BasaltHost`.** Pure-TS `main.ts` creates exactly one
  `BasaltHost` with one `DisposableStore`, surviving splash, vault switches, and
  recovery. It owns the transport and generated endpoint tables, the shared
  `app.events` bus, settings (app layer plus replaceable active-vault overlay),
  command and keybinding factories with their scopes and single keydown
  listener, appearance/theme/zoom/chrome, host overlay/notice/recovery state,
  clipboard and file drag-and-drop, lazy WASM, boot failure screen, transition
  overlay, `HostDevBridge`, and the single lazy React escape root.
- **No vault path.** Only the pure-TS splash/chooser exists; no `VaultRuntime`,
  workspace, or view services are constructed.
- **Vault lifetime — `VaultRuntime` / `AppHub`.** With an active vault,
  `VaultRuntime` (implementing the pure `AppHub` contract) is constructed
  synchronously, hydrated from the boot payload, and attached before first
  paint. It owns a `DisposableStore` plus reset registry, the vault client and
  columnar `VaultTreeIndex`, `DocumentAuthority`, `ViewStateRegistry`, the
  imperative `Workspace` with `DragController` and persistence, `ViewRegistry`
  and `ViewHost`, the plugin host and contribution registry, search and graph
  sessions, recents, bookmarks, tags, notices routed from the host, and bounded
  vault-scoped presentation caches.
- **Switching and quitting.** A vault switch flushes `DocumentAuthority` and
  workspace persistence first; remaining dirty documents, errors, or timeout
  abort cleanly with edits intact. On success the old runtime is disposed,
  Rust activates the target vault (`set_vault`), and the new runtime is
  constructed, hydrated, and attached before paint. Quit uses the same flush
  barrier before `flush_and_close`; recovery and overlay state never crosses a
  switch.

## Data flow and persistence

- Rust owns file, metadata/index, search, graph, classification, mutation, and
  reusable cache truth. Renderer-origin writes route through the Rust write lane;
  the renderer keeps no generic mirror cache.
- Rust-origin events travel on the direct v5 wire as framed event messages
  carrying `(coreInstanceId, vaultEpoch)`. The single renderer ingress
  (`apps/desktop/src/renderer/shared/app/eventIngress.ts`) fences events by
  identity/revision, classifies once, and emits typed `app.events` topics.
  Views pull on visible mount and re-pull on the narrow invalidation topic
  naming their data; hidden views read nothing. There is no second event bus.
- redb `WorkspaceDb` (`.basalt/workspace.redb`) is the authoritative per-vault
  store for workspace snapshot v5 and recovery, vault settings, bookmarks,
  file/folder view state, snippets, tag records, named workspaces, onboarding,
  and theme bundle state. App bootstrap lives in `config.json`; `VaultDb` and
  the search index are disposable derived caches; legacy vault JSON is
  compatibility import/export only.

## Views and workspace

`features/workspace/{core,dnd,persistence}` is imperative DOM with no React and
no Zustand: `Workspace`, `WorkspaceLeaf`, `WorkspaceTabs` (panes), sidedocks,
and ribbon own the layout tree, one `DragController` owns drag hit-testing, and
snapshot hydration/migration lives in `persistence/`.

First-party views implement the native `BasaltView` lifecycle and are mounted by
`ViewHost` on stable `leaf.contentEl` — lazily on first visibility, once per
stable leaf id, and never remounted on move or hide. `OverlayHost` is an
imperative host-owned stack. React is quarantined to the single lazy
`app-shell/vendorEscapeRoot.tsx` used only by the Excalidraw drawing island and
the XYFlow canvas island; zero first-party React remains. See
[Registries and Contributions](./registries.md) for view, command, keybinding,
and overlay registration, and [Workbench Lexicon](./lexicon.md) for the
vocabulary.

If this page disagrees with
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md),
the root map wins and the summary should be corrected in the same change.
