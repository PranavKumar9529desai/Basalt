# Workbench registry

- Status: accepted

**The workbench shell renders from registries; features and plugins contribute to registries. The shell imports no feature component directly.** This is the single architectural spine for side docks, central editor panes, modal card previews, commands and plugin contributions.

One vocabulary everywhere: **Workspace** = whole main surface (split pane tree + docks); **Ribbon** = far-left quick-action strip; **Side dock** = collapsible left/right panel; **View** = a registered component (dock, pane or both); **Pane** = split region holding a tab group; **Leaf** = one tab's content kind; **Tab** = an open item in a pane's strip. These replace `ActivityBar`, `Sidebar`/`RightSidebar`, ad-hoc panels/groups and `PaneContent` switch logic.

The initial two-registry design (`viewRegistry` for docks, `leafRegistry` for panes) is rejected: parallel registries duplicated extension routing, diverged in lookups and created artificial seams. There is one singleton `viewRegistry` in `@workspace/views` with a unified `ViewDescriptor`: stable unique `type` (`markdown`, `canvas`, `drawing`, `kanban`, `calendar`, `graph`, …), `placement?: "dock" | "pane" | "both"`, `extensions?: string[]` with longest-extension matching via `viewTypeForPath`, a `component`, and declarative capability flags (`canRename`, `canToggleMode`, `canPin`, `keepAlive`, `closable`, `defaultOpen`, `dockable`) — the shell consults flags, never component-type switches. A companion `previewRegistry` maps view types to rich preview components for search/switcher modals. Decoupled view services (`installViewServices`/`useViewServices`) expose `openNote`, `renameNote`, `markTabDirty`, `findNote` without importing feature stores into views. Boot registration is deterministic and explicit in `app-shell/registrations.ts`, once for all core docks and panes; plugins register dynamically at runtime.

Orchestration that spans two or more features lives in `shared/` (never inside a feature or the shell); shell glue stays in `app-shell/`, and `packages/` primitives never import app features.

**Invariants:** adding a panel is one `registerView({...})` call with no shell surgery; first-party features and plugins use the identical path; registries are import-side-effect-safe or explicitly registered at boot (prefer explicit lists for determinism); `packages/views` is a leaf dependency with no imports from app features. Registration returns `IDisposable` and callers add it to a `DisposableStore`.

**Non-goals:** no DI container; no dual registry or `leafRegistry` class; no big-bang renames. Extended by the split-pane layout tree, settings section registry, side-dock groups, leaf-kind resolution, nested palette commands, plugin workbench integration, and transactional workspace persistence.
