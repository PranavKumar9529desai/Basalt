# File Organization (Current Structure)

> Extracted from CONVENTIONS.md §9 (2026-09-14). Compact tree lives in AGENTS.md.

```
apps/desktop/src/renderer/
├── app-shell/                     # Layout composition (thin glue, no orchestration)
│   ├── Boot.tsx                   # One-time boot: settings seed + tab hydration (ADR-038)
│   ├── Shell.tsx                  # Workspace grid + header band
│   ├── Overlays.tsx               # Lazy modals / context menus
│   ├── Ribbon.tsx                 # Far-left quick-access bar
│   ├── StatusBar.tsx              # Note name + word/char counts
│   ├── SideDock.tsx               # Generic registry-driven dock (knows no views, ADR-043)
│   ├── DockGroup.tsx, DockTab.tsx # Dock tab chrome (ADR-043)
│   ├── ThemeProvider.tsx          # SAT theming + injectable persistence
│   ├── registrations.ts           # ★ viewRegistry + leafRegistry entries (ADR-011/057)
│   ├── tti.ts                     # TTI instrumentation marks
│   └── views/                     # Registered dock views (FileExplorer, Search, Bookmarks,
│                                  #   Backlinks, Tags, CalendarView, AssetsView)
├── shared/                        # Cross-feature orchestration (imports 2+ features)
│   ├── events/                     # AppEventBridge: the single vault-batch ingress (ADR-107)
│   ├── useWorkspace.ts            # useWorkspace — the single cross-feature orchestrator
│   ├── AppProvider.tsx            # useWorkspace + app context for views (ADR-011)
│   ├── useLeafServices.ts         # LeafProps services bag consumed by feature hooks
│   ├── LeafHeader.tsx             # Per-leaf chrome band
│   ├── activeEditor.ts            # Active editor controller tracking
│   ├── clipboardService.ts        # Session clipboard: OS read/write, rich paste (ADR-041/055)
│   ├── openEntry.ts               # Entry routing: facts → view or OS (ADR-062)
│   ├── pluginEventBus.ts, usePluginBridge.tsx, PluginLeafHost.tsx   # Plugin seams (ADR-049/057)
│   ├── PluginIframeLeaf.tsx (sandboxed iframe leaf host, ADR-049)   │
│   ├── useShellCommands.ts, usePreviewDeps.ts, useDebouncedDocument │
│   ├── CommunityPluginProvider.tsx, useCalendar.ts
│   ├── commands/                  # Side-effect command registrations (editorCommands,
│   │                              #   workspaceCommands, tableCommands, dockCommands,
│   │                              #   devBenchmarks)
│   ├── file-dnd/, gestures/, benchmarks/
│   └── index.ts                   # shared barrel
├── features/                      # Business logic, one dir per domain, zero cross-imports
│   ├── editor/
│   │   ├── components/            # Host, EditorView, InlineTitle, ScrollContainer, StatusLine,
│   │   │                          #   ContextMenu, ConflictBanner, PasteAsPicker, CommandPalette,
│   │   │                          #   frontmatter.wasm
│   │   ├── controller/            # EditorController (+ test)
│   │   ├── hooks/                 # useEditor, useNoteIO, useLatestRef
│   │   ├── lib/                   # saveManager, reconcile, pruneCache, registry, frontmatter,
│   │   │                          #   htmlToMarkdown, pasteAsPicker (+ tests)
│   │   ├── store/                 # activeNote, renameSignal, tableCursor (index barrel)
│   │   ├── types.ts, index.ts
│   ├── tabs/
│   │   ├── components/            # TabStrip, TabDragGhost, EdgeDropZones, SplitPane, PaneRenderer
│   │   ├── hooks/                 # useTabDnD, useDockDnd, useTabPersistence
│   │   ├── lib/                   # layoutTree, dockTabContext, dnd/, ids, constants
│   │   ├── store/                 # core.ts + persistence.ts (+ selectors, types, index barrel;
│   │   │                          #   core/ subdir decomposes core.ts)
│   │   ├── types.ts, index.ts
│   ├── vault/
│   │   ├── hooks/                 # useVaultTree, useVaultSelection, useVaultMutations,
│   │   │                          #   useVaultController, useVaultContextMenu, useVaultClipboard,
│   │   │                          #   useIndexingSnapshot (+ testUtils)
│   │   ├── components/            # FileTree, BacklinksView, IndexingProgressToast,
│   │   │                          #   VaultSplash
│   │   ├── lib/                   # copyActions
│   │   ├── types.ts, index.ts
│   ├── tags/                      # Tags pane: canonical keys + direct/subtree counts
│   │   ├── components/            # TagsView (+ test)
│   │   ├── lib/                   # tagTree (arranges canonical keys, no identity rules)
│   │   ├── types.ts, index.ts
│   ├── search/
│   │   ├── components/            # SearchModal, QuickSwitcher, SearchResultRows, PreviewPane/
│   │   ├── lib/                   # commands.ts, searchApi, benchmark
│   │   ├── store.ts (+ test), types.ts, index.ts
│   ├── settings/
│   │   ├── components/            # SettingsModal, SettingsNav, SettingsContent, sections/,
│   │   │                          #   controls/ (SettingDropdown/Slider/Toggle/…), layout/
│   │   ├── lib/                   # settings-data (useSetting/useSettingsStore), registry
│   │   │                          #   (settingsRegistry), registrations, commands, appearance-effects,
│   │   │                          #   communityPluginContext
│   │   ├── specs/                 # per-section setting specs (general, editor, filesLinks, …)
│   │   ├── store.ts               # useSettingsModalStore (modal chrome)
│   │   ├── types.ts, index.ts
│   ├── graph/                     # Graph leaf (imports useLeafServices from @workspace/views —
│   │   ├── components/            # Graph, GraphControls, GraphContextMenu (+ graph_sim.wasm)
│   │   ├── parity/                # dev-only frozen fixture + WebGL/PIXI A/B harness
│   │   ├── hooks/use-graph-engine/# hook, camera, scene, draw, theme, interactions, loader, rebuild
│   │   ├── lib/                   # filters, geometry, labels, excerpt, graphWorker, graphData,
│   │   │                          #   localGraph, nodeScale, trace, benchState, benchmark,
│   │   │                          #   persistedState, themeColors
│   │   ├── types.ts, index.ts
│   ├── tasks/                     # Native task management (ADR-040)
│   │   ├── components/            # CreateTaskModal/, query-block/ (toolbar, rowMenu, islands)
│   │   ├── hooks/                 # useTaskActions
│   │   ├── lib/                   # commands.ts, rowActions
│   │   ├── store.ts, types.ts, index.ts
│   ├── canvas/                    # Infinite canvas leaf (@xyflow/react, ADR-028)
│   │   ├── components/            # CanvasView, CanvasCardEditor, CanvasToolbar, GuidelineLines,
│   │   │                          #   AssetPickerModal, NotePickerModal, CanvasContextMenu
│   │   ├── nodes/, edges/         # FileNode, LinkNode, TextCardNode, GroupNode, CardHandles, CanvasEdge
│   │   ├── hooks/                 # useCanvasScene, useCanvasSelection, …
│   │   ├── lib/                   # commands, clipboard, colors, mapper, connections, guidelines,
│   │   │                          #   nodeKinds, serializer
│   │   ├── types.ts, index.ts
│   ├── drawing/                   # Native drawing leaf, Excalidraw format (ADR-028)
│   │   ├── components/            # DrawingView, ExcalidrawWrapper, DrawingHeaderActions
│   │   ├── hooks/                 # useDrawingState
│   │   ├── lib/                   # scene, export, pasteImage, canvasFilterShim
│   │   ├── types.ts, index.ts
│   ├── kanban/                    # Kanban board leaf (ADR-042)
│   │   ├── components/, hooks/    # KanbanView + board internals; useKanbanBoard
│   │   ├── lib/, store.ts, types.ts, index.ts
│   ├── calendar/                  # FullCalendar month/week/day/agenda leaf (ADR-051, basalt-calendar)
│   ├── templates/                 # Templates + daily notes core plugins (ADR-046)
│   ├── export/                    # PDF export (ADR-024)
│   ├── assets/                    # Asset health audit + orphan cleanup
│   └── plugins/                   # WASM plugin manager & state (ADR-046/056)
│       ├── hooks/                 # usePlugins, usePluginEvents
│       ├── lib/                   # api (IPC callers), commands
│       ├── store.ts, types.ts, index.ts

├── routes/                        # TanStack Router — exactly 1 route ("/")
│   ├── __root.tsx
│   └── index.tsx
└── main.tsx
```

## Layer rules (seams agents must not cross)

- features/ import only their own `index.ts` surfaces; cross-feature wiring
  lives in shared/ (types-only exception via `types.ts`).
- packages/ NEVER touch the host runtime (`electron`), IPC, or Zustand (ADR-001/007).
- crates/ are pure compute — the native command layer
  (`crates/basalt-napi/src/commands/`) is the only place that binds them to
  the app.

Direction (view registry, leaf types, pane splits) is defined in
[ADR-011](../adr/foundations/0011-workbench-registry.md) — update this section
as phases land.
