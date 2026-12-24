# Workbench registry

> **Amended by [ADR-0149](0149-imperative-host-vault-runtime-app-api.md) and [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md):**
> `ViewDescriptor`'s primary contract is the native `BasaltView`
> factory/lifecycle; React components are adapted only through the temporary
> legacy bridge. All view metadata (`navigation`, side/dock/ribbon placement,
> icon, capabilities) lives on the descriptor; registration is explicit from
> feature runtime descriptors. Registry-first rendering stands.

- Status: accepted — registry contract amended by [ADR-0139](../ui-layout/0139-unified-imperative-workspace-and-app-hub.md) §2.3: one `ViewDescriptor` on the App hub's `ViewRegistry` (`app.views.register(ViewDescriptorInput)`) replaces the leaf/view split, and `navigation: boolean` decides whether a focused leaf updates the active note target. Registry-first rendering, declarative chrome flags and boot registration stand.

**The workbench shell renders from registries; features and plugins contribute to registries. The shell imports no feature component directly.** This is the single architectural spine for side docks, editor panes, modal card previews, commands and plugin contributions.

One vocabulary everywhere: **Workspace** = the imperative workspace tree (`features/workspace/core/`); **Ribbon** = far-left quick-action strip; **Side dock** = collapsible left/right panel; **View** = a registered component (dock, pane or both); **Tab** = an open leaf in a pane's strip; **Leaf** = one open document's content; **Pane** = split region holding a tab strip. There is one `ViewRegistry` on the hub (`app.views`), with a unified `ViewDescriptor` per view type: stable unique `type` (`markdown`, `canvas`, `drawing`, `kanban`, `calendar`, `graph`, …), `extensions` with longest-extension matching, a `component`, an optional `preview` component, and declarative capability flags (`canRename`, `canToggleMode`, `canPin`, `keepAlive`, `closable`, `defaultOpen`, `dockable`, `navigation`). The shell consults flags, never component-type switches. The old `leafRegistry` and a second registry are rejected: parallel registries duplicated extension routing, diverged in lookups and created artificial seams.

Orchestration that spans two or more features lives in `shared/` (never inside a feature or the shell); shell glue stays in `app-shell/`, and `packages/` primitives never import app features. A leaf's view pulls its data through the hub (`app.vault`, `app.endpoints`, `app.metadata`-equivalent pulls) — registration declares what to render, never a data store.

**Invariants:** adding a panel is one `app.views.register({...})` call with no shell surgery; first-party features and plugins use the identical path; registrations are explicit and deterministic in `app-shell/registrations.ts` (boot) and `ContributionHost` (plugins); `packages/views` is a leaf dependency with no imports from app features. Registration returns an `IDisposable` and callers add it to a `DisposableStore`.

**Non-goals:** no DI container; no dual registry or `leafRegistry` class; no big-bang renames. Extended by the imperative workspace tree (ADR-0139), settings section registry, leaf-kind resolution, nested palette commands, plugin workbench integration, and transactional workspace persistence.
