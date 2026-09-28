# File Organization (Current Structure)

> Extracted from CONVENTIONS.md §9 (2026-09-14). Compact tree lives in AGENTS.md.

```
apps/tauri/src/
├── app-shell/                     # Layout composition (thin glue, no orchestration)
│   ├── Boot.tsx                   # One-time boot: settings seed + tab hydration (ADR-046)
│   ├── Shell.tsx                  # Workspace grid + header band
│   ├── Overlays.tsx               # Lazy modals / context menus
│   ├── Ribbon.tsx                 # Far-left quick-access bar
│   ├── StatusBar.tsx              # Note name + word/char counts
│   ├── SideDock.tsx               # Generic registry-driven dock (knows no views, ADR-051)
│   ├── DockGroup.tsx, DockTab.tsx # Dock tab chrome (ADR-051)
│   ├── ThemeProvider.tsx          # SAT theming + injectable persistence
│   ├── registrations.ts           # ★ viewRegistry + leafRegistry entries (ADR-018/057)
│   ├── tti.ts                     # TTI instrumentation marks
│   └── views/                     # Registered dock views (FileExplorer, Search, Bookmarks,
│                                  #   Backlinks, Tags, CalendarView, AssetsView)
├── shared/                        # Cross-feature orchestration (imports 2+ features)
│   ├── useWorkspace.ts            # useWorkspace — the single cross-feature orchestrator
│   ├── AppProvider.tsx            # useWorkspace + app context for views (ADR-018)
│   ├── useLeafServices.ts         # LeafProps services bag consumed by feature hooks
│   ├── LeafHeader.tsx             # Per-leaf chrome band
│   ├── activeEditor.ts            # Active editor controller tracking
│   ├── mediaServer.ts             # ADR-034 loopback HTTP server for embed media
│   ├── clipboardService.ts        # Session clipboard: OS read/write, rich paste (ADR-049/055)
│   ├── resolveLeafType.ts         # Path + frontmatter → leaf type (ADR-052/057)
│   ├── pluginEventBus.ts, usePluginBridge.tsx, PluginLeafHost.tsx   # Plugin seams (ADR-056/057)
│   ├── PluginIframeLeaf.tsx (sandboxed iframe leaf host, ADR-058)   │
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
│   │   ├── components/            # TabsBar, TabDragGhost, EdgeDropZones, SplitPane, PaneRenderer
│   │   ├── hooks/                 # useTabDnD, useDockDnd, useTabPersistence
│   │   ├── lib/                   # layoutTree, dockTabContext, dnd/, ids, constants
│   │   ├── store/                 # core.ts + persistence.ts (+ selectors, types, index barrel;
│   │   │                          #   core/ subdir decomposes core.ts)
│   │   ├── types.ts, index.ts
│   ├── vault/
│   │   ├── hooks/                 # useVaultTree, useVaultSelection, useVaultMutations,
│   │   │                          #   useVaultController, useVaultContextMenu, useVaultClipboard,
│   │   │                          #   useIndexingProgress (+ testUtils)
│   │   ├── components/            # FileTree, BacklinksView, TagsView, IndexingProgressToast,
│   │   │                          #   VaultSplash
│   │   ├── lib/                   # copyActions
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
│   │   ├── hooks/use-graph-engine/# hook, camera, scene, draw, theme, interactions, loader, rebuild
│   │   ├── lib/                   # filters, geometry, labels, excerpt, graphWorker, graphData,
│   │   │                          #   localGraph, nodeScale, trace, benchState, benchmark,
│   │   │                          #   persistedState, themeColors
│   │   ├── types.ts, index.ts
│   ├── tasks/                     # Native task management (ADR-048)
│   │   ├── components/            # CreateTaskModal/, query-block/ (toolbar, rowMenu, islands)
│   │   ├── hooks/                 # useTaskActions
│   │   ├── lib/                   # commands.ts, rowActions
│   │   ├── store.ts, types.ts, index.ts
│   ├── canvas/                    # Infinite canvas leaf (@xyflow/react, ADR-035)
│   │   ├── components/            # CanvasView, CanvasCardEditor, CanvasToolbar, GuidelineLines,
│   │   │                          #   AssetPickerModal, NotePickerModal, CanvasContextMenu
│   │   ├── nodes/, edges/         # FileNode, LinkNode, TextCardNode, GroupNode, CardHandles, CanvasEdge
│   │   ├── hooks/                 # useCanvasScene, useCanvasSelection, …
│   │   ├── lib/                   # commands, clipboard, colors, mapper, connections, guidelines,
│   │   │                          #   nodeKinds, serializer
│   │   ├── types.ts, index.ts
│   ├── drawing/                   # Native drawing leaf, Excalidraw format (ADR-047)
│   │   ├── components/            # DrawingView, ExcalidrawWrapper, DrawingHeaderActions
│   │   ├── hooks/                 # useDrawingState
│   │   ├── lib/                   # scene, export, pasteImage, canvasFilterShim
│   │   ├── types.ts, index.ts
│   ├── kanban/                    # Kanban board leaf (ADR-050)
│   │   ├── components/, hooks/    # KanbanView + board internals; useKanbanBoard
│   │   ├── lib/, store.ts, types.ts, index.ts
│   ├── calendar/                  # FullCalendar month/week/day/agenda leaf (ADR-059, basalt-calendar)
│   ├── templates/                 # Templates + daily notes core plugins (ADR-036)
│   ├── export/                    # PDF export (ADR-031)
│   ├── assets/                    # Asset health audit + orphan cleanup
│   └── plugins/                   # WASM plugin manager & state (ADR-054/056)
│       ├── hooks/                 # usePlugins, usePluginEvents
│       ├── lib/                   # api (IPC callers), commands
│       ├── store.ts, types.ts, index.ts

├── routes/                        # TanStack Router — exactly 1 route ("/")
│   ├── __root.tsx
│   └── index.tsx
└── main.tsx
```

Direction (view registry, leaf types, pane splits) is defined in
[ADR-018](docs/adr/018-registry-driven-workbench.md) — update this section
as phases land.
