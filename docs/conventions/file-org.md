# File Organization (Current Structure)

> Extracted from CONVENTIONS.md §9 (2026-09-14). Compact tree lives in AGENTS.md.

```
apps/tauri/src/
├── app-shell/                     # Layout composition (thin glue, no orchestration)
│   ├── Shell.tsx                  # Workspace grid + header band; tab handlers inlined
│   ├── Overlays.tsx               # Lazy modals / context menus
│   ├── Ribbon.tsx                 # Far-left quick-access bar
│   ├── SideDock.tsx               # Generic registry-driven dock (knows no views)
│   ├── ThemeProvider.tsx          # SAT theming + injectable persistence
│   ├── registrations.ts           # ★ viewRegistry + leafRegistry entries
│   └── views/                     # Registered dock views (FileExplorer, Backlinks, Tags,
│                                  #   AssetsView, CalendarView, TableControls)
├── shared/                        # Cross-feature orchestration (imports 2+ features)
│   ├── useWorkspace.ts            # useWorkspace — the single cross-feature orchestrator
│   ├── Boot.tsx                   # One-time boot + two-tier cache load
│   ├── AppProvider.tsx            # useWorkspace + app context for views (ADR-018)
│   ├── ViewHeader.tsx             # Per-leaf chrome band
│   ├── clipboardService.ts        # Session clipboard: typed copy/cut, rich paste
│   ├── tabCommands.ts             # Tab commands needing active-note state
│   ├── useCalendar.ts             # Calendar dock + date math
│   ├── leafType.ts                # Leaf type ↔ file-extension mapping
│   ├── commands/                  # App-level command registrations (editorCommands,
│   │                              #   tableCommands, devBenchmarks)
│   ├── fileDnd/, gestures/        # Pointer-drag file/tab DnD helpers
│   └── index.ts                   # shared barrel
├── features/                      # Business logic, one dir per domain, zero cross-imports
│   ├── editor/
│   │   ├── components/            # Host, EditorView, InlineTitle, ScrollContainer, StatusLine,
│   │   │                          #   ContextMenu, ConflictBanner, PasteAsPicker, CommandPalette
│   │   ├── controller/            # EditorController (+ test)
│   │   ├── hooks/                 # useEditor, useNoteIO, useLatestRef
│   │   ├── lib/                   # saveManager, reconcile, pruneCache, registry, frontmatter,
│   │   │                          #   htmlToMarkdown, pasteAsPicker (+ tests)
│   │   ├── store/                 # activeNote.ts, renameSignal.ts, tableCursor.ts (index barrel)
│   │   ├── commands.ts, types.ts, index.ts
│   ├── tabs/
│   │   ├── components/            # TabsBar, TabDragGhost, EdgeDropZones, SplitPane, PaneRenderer
│   │   ├── hooks/                 # useTabDnD, useTabPersistence (+ hooks/lib: dragState, dropExec)
│   │   ├── lib/                   # layoutTree, ids, constants
│   │   ├── store/                 # core.ts + persistence.ts (+ selectors, types, index barrel;
│   │   │                          #   core/ subdir decomposes core.ts)
│   │   ├── types.ts, index.ts
│   ├── vault/
│   │   ├── hooks/                 # useVaultTree, useVaultSelection, useVaultMutations,
│   │   │                          #   useVaultController, useVaultContextMenu, useVaultClipboard,
│   │   │                          #   useIndexingProgress (+ hooks/lib: commit/create/menu actions)
│   │   ├── components/            # FileTree, BacklinksSidebar, TagsSidebar, IndexingProgressToast,
│   │   │                          #   VaultSplash
│   │   ├── lib/                   # deleteFlow
│   │   ├── types.ts, index.ts
│   ├── search/
│   │   ├── components/            # SearchModal, QuickSwitcher, SearchResultRows, PreviewPane/
│   │   ├── lib/                   # commands.ts, searchApi, benchmark
│   │   ├── store.ts, types.ts, index.ts
│   ├── settings/
│   │   ├── components/            # SettingsModal, SettingsNav, SettingsPanel, sections/,
│   │   │                          #   controls/ (SettingDropdown/Slider/Toggle/…), layout/
│   │   ├── lib/                   # settings-data (useSettingsStore + useSetting), registry, commands
│   │   ├── specs/                 # per-section setting specs (general, editor, filesLinks, …)
│   │   ├── store.ts               # useSettingsModalStore (modal chrome)
│   │   ├── types.ts, index.ts
│   ├── graph/                     # Graph leaf (imports useLeafServices from @workspace/views —
│   │   │                          #   no direct feature imports)
│   │   ├── components/            # Graph, GraphControls, GraphContextMenu (+ graph_sim.wasm)
│   │   ├── hooks/useGraphEngine/  # hook, camera, scene, draw, theme, interactions, loader, rebuild
│   │   ├── lib/                   # graphData, spatialGrid, nodeScale, localGraph, filters, labels
│   │   └── index.ts
│   ├── tasks/                     # Native task management (ADR-048)
│   │   ├── components/            # CreateTaskModal/, query-block/ (toolbar, rowMenu, islands)
│   │   ├── hooks/                 # useTaskActions
│   │   ├── lib/                   # commands.ts, rowActions
│   │   ├── store.ts, index.ts
│   ├── canvas/                    # Infinite canvas leaf (@xyflow/react, ADR-035)
│   │   ├── components/            # CanvasView, CanvasCardEditor, CanvasToolbar, GuidelineLines,
│   │   │                          #   AssetPickerModal, NotePickerModal, CanvasContextMenu
│   │   ├── nodes/, edges/         # FileNode, LinkNode, TextCardNode, GroupNode, CardHandles, CanvasEdge
│   │   ├── hooks/                 # useCanvasState, useCanvasSelection, useCanvasPersistence, …
│   │   ├── lib/                   # commands.ts, clipboard, colors, mapper, connections, guidelines
│   │   ├── types.ts, index.ts
│   ├── drawing/                   # Native drawing leaf, Excalidraw format (ADR-047)
│   │   ├── components/            # DrawingView, DrawingEmbed, ExcalidrawWrapper, DrawingHeaderActions
│   │   ├── hooks/                 # useDrawingState
│   │   ├── lib/                   # scene, export, pasteImage, canvasFilterShim
│   │   ├── types.ts, index.ts
│   ├── calendar/                  # shadcn Calendar dock + dailies section (CalendarDock.tsx)
│   ├── templates/                 # Templates + daily notes core plugins (ADR-036)
│   │   ├── components/            # picker
│   │   ├── lib/                   # commands, expand-template, date-format, split-frontmatter
│   │   ├── picker-store.ts, index.ts
│   ├── export/                    # PDF export (ADR-031)
│   │   ├── components/            # ExportDialog
│   │   ├── lib/                   # pdf, commands
│   │   ├── store.ts, types.ts, index.ts
│   ├── assets/                    # Asset health audit + orphan cleanup
│   │   ├── components/            # AssetsView, AssetRow
│   │   ├── hooks/                 # useAssetsIPC
│   │   ├── store.ts, types.ts, index.ts
│   └── plugins/                   # WASM plugin manager & state (ADR-054)
│       ├── hooks/                 # usePlugins, usePluginEvents
│       ├── lib/                   # IPC callers, plugin utilities
│       ├── store.ts, types.ts, index.ts

├── routes/
│   ├── __root.tsx
│   └── index.tsx
└── main.tsx

packages/ui/src/components/
├── ui/                            # shadcn primitives only
├── brand/                         # BasaltMark, BasaltWordmark
├── ribbon/                        # Ribbon + RibbonItem (quick-access bar)
├── sidebar/
├── tabs/
├── file-tree/
├── command-palette/
├── confirm-dialog/
├── input-dialog/
├── palette-shell/
├── header-band/                   # HeaderBandRule (header-band hairline)
├── icons/
├── indexing-toast/                # IndexingProgressToast
└── (no loose files at components/ level)
```

Direction (view registry, leaf types, pane splits) is defined in
[ADR-018](docs/adr/018-registry-driven-workbench.md) — update this section
as phases land.
