# ADR-011: Registry-Driven Workbench

**Decision (TL;DR):** Unified `viewRegistry` + `previewRegistry` + `commandService`; the architectural spine uniting side docks, central editor tab panes, and modal card previews.

## Status

Accepted (2026-06-25) — **Implemented & Architecture Unified (2026-09)**

**Extended by:**

- [ADR-025](../ui-layout/025-split-pane-layout-tree.md) (Split Pane Layout Tree — recursive layout and sash resizing)
- [ADR-030](030-settings-system-architecture.md) (Settings System Architecture — declarative section registry)
- [ADR-043](../ui-layout/043-obsidian-style-side-dock.md) (Obsidian-Style Side Docks — dock groups, icon strips, view affordances)
- [ADR-044](044-leaf-kind-resolution.md) (Leaf-Kind Resolution — unified extension and marker evaluation)
- [ADR-046](../plugins/046-wasm-plugin-host.md), [ADR-048](../plugins/048-plugin-workbench-integration-and-runtime.md), [ADR-049](../plugins/049-dynamic-plugin-leaf-types.md), [ADR-050](../plugins/050-sandboxed-iframe-leaf-ui.md) (WASM Plugin Host & Workbench Runtime)
- [ADR-056](../cache-storage/056-workspace-database-redb.md) (Transactional Workspace Persistence with dedicated `redb`)
- [ADR-062](../ui-layout/062-nested-palette-commands-and-quickpick.md) (Declarative Nested Command Steps & QuickPick Architecture)

## Context

Basalt's goal is an Obsidian-class desktop Markdown workspace that eventually
supports plugins capable of changing the UI. Today the workbench shell is
hard-coded JSX: `RightSidebar` imports `BacklinksSidebar` directly, `Sidebar`
imports `FileTree`, `ActivityBar` hardcodes its items, and the layout exists
only as compiled React in `WorkspaceView`.

This has three costs:

1. **Every new panel requires shell surgery** — adding a graph view means
   editing 3+ shell files and threading props through `useWorkspace`.
2. **Plugins are impossible** — a plugin cannot edit our JSX; it can only
   register into something.
3. **No pane splits, ever** — a singular `pane` in the tabs store cannot
   become a tree of panes without a view abstraction to place inside them.

VS Code and Obsidian — the two reference applications for this problem —
converged on the same answer: **the shell renders from registries; everything
else (including first-party features) contributes to registries.** Obsidian's
plugin API is almost entirely registry calls (`registerView`, `addRibbonIcon`,
`addCommand`); VS Code's `contributes` in `package.json` is a declarative
registry, and its own core features register through the identical path as
extensions.

Basalt already proves the pattern works here: `packages/commands` and
`packages/keybindings` are registries, and features meet the shell only
through string keys.

## Decision

### Governing principle

**The workbench shell renders from registries. Features, and eventually
plugins, contribute to registries. The shell imports no feature component
directly.**

### Lexicon (adopted from Obsidian)

All workbench code uses one vocabulary.

| Term          | Meaning                                                                                        | Replaces                         |
| ------------- | ---------------------------------------------------------------------------------------------- | -------------------------------- |
| **Workspace** | The whole main surface; owns the split pane tree and side docks                                | `WorkspaceView` layout role      |
| **Ribbon**    | Far-left vertical strip of quick actions (`Ribbon.tsx`)                                        | `ActivityBar` (VS Code term)     |
| **Side dock** | Left/right collapsible panel hosting dock groups (`SideDock.tsx`, ADR-043)                     | `Sidebar` / `RightSidebar`       |
| **View**      | A registered component in `viewRegistry` (can be placed in dock, pane, or both)                | ad-hoc "panel"/"sidebar content" |
| **Pane**      | A split region of the workspace holding a tab group (`LayoutNode`, ADR-025)                    | `TabGroupFrame` / "group"        |
| **Leaf**      | One tab's content kind, resolved against `viewRegistry` (`tab.viewType` / `ViewRenderContext`) | `PaneContent` switch logic       |
| **Tab**       | An open item in a pane's tab strip (`TabModel`, `TabsBar`)                                     | ad-hoc tab state                 |

### Architecture Evolution: Single Unified `viewRegistry`

The initial design envisioned two separate registries: `viewRegistry` for
side docks and `leafRegistry` for central editor panes.

**The unified architecture (`packages/views`):**
Parallel registries introduced duplicate extension routing, divergent lookups,
and artificial seams. The workbench unified these into a single authoritative
registry:

1. **Single registry singleton**: `viewRegistry` in `@workspace/views`.
2. **Unified `ViewDescriptor`**:
   - `type`: stable unique id (e.g. `"file-explorer"`, `"markdown"`, `"canvas"`, `"drawing"`, `"kanban"`, `"calendar"`, `"graph"`).
   - `placement?: "dock" | "pane" | "both"`: declares where the view may mount.
   - `extensions?: string[]`: handled file extensions. `viewRegistry.viewTypeForPath(path)` provides longest-extension matching.
   - `component`: React component accepting `ViewProps` (pane tabs) or empty props (docks).
   - Declarative capabilities: `canRename`, `canToggleMode`, `canPin`, `keepAlive`, `closable`, `defaultOpen`, `dockable`. The shell consults descriptor flags directly rather than hardcoding component-type switches.
3. **Companion `previewRegistry`**: maps view types to rich card preview components for search and switcher modals (`DrawingPreview`, `KanbanPreview`, `CanvasPreview`).
4. **Decoupled view services**: an installed module singleton (`installViewServices` / `useViewServices`) exposes workspace actions (`openNote`, `renameNote`, `markTabDirty`, `findNote`) without importing feature stores into views.
5. **Deterministic boot registration**: `apps/desktop/src/renderer/app-shell/registrations.ts` registers all core dock and pane views once at boot. WASM plugins register dynamically via `usePluginBridge` (ADR-048).

### Completed implementation phases

1. ✅ **Unified view registry** — `packages/views` exports `viewRegistry`; dock panels and editor panes register through one interface.
2. ✅ **Central editor pane resolution** — tabs carry `viewType` and resolve via `viewRegistry.get(tab.viewType || "markdown")`.
3. ✅ **Split pane layout tree (ADR-025)** — recursive `PaneRenderer` with proportional sash resizing and `workspace.json` v2 serialization.
4. ✅ **Obsidian-style side docks (ADR-043)** — dock groups with icon strips, close/reorder/pin affordances, and unified `docks` state in `TabsState`.
5. ✅ **WASM plugin host (ADR-046/048/049/050)** — third-party plugins register views, commands, and leaves into the shared registries at runtime.

### Non-goals

- No DI container (VS Code's `InstantiationService` is the wrong weight).
- No dual-registry divergence: `leafRegistry` is not a separate class; `viewRegistry` unifies both surfaces.
- No big-bang renames across the codebase.

## Consequences

- Adding a panel becomes one `registerView({...})` call; the shell is
  untouched.
- First-party features and future plugins use the identical registration
  path — the plugin story is the architecture, not a separate project.
- Registries must be import-side-effect safe (same pattern as
  `shared/tabCommands.ts`) or registration must be explicit at boot;
  prefer explicit boot-time registration lists for determinism.
- `packages/views` is a leaf dependency: no imports from `apps/desktop`
  features, mirroring `packages/commands`.
- See [ADR-089](089-hierarchical-scopes-and-dual-phase-commands.md) for the command execution and keybinding scope architecture.
