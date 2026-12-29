# Basalt Canvas Feature (`features/canvas`)

> Native JSON Canvas 1.0 workspace (ADR-028). See
> [the parity spec](../../../../../../docs/canvas-obsidian-parity-spec.md).

## Overview

Canvas is a first-party Vanilla TypeScript `BasaltView` mounted on
`leaf.contentEl`. It renders the board with DOM + SVG, keeps spatial queries in
`rbush`, and owns its chrome through `@workspace/ui` vanilla primitives. There
is no React or XYFlow runtime in this feature.

`.canvas` files are JSON Canvas documents (`types.ts`):
`CanvasDocument { nodes, edges }` with text, file, link, and group nodes.

## Module Layout

```
features/canvas/
├── index.ts              # Lazy UI entry: createNativeCanvasView, commands, file helpers
├── runtime.ts            # Boot-safe runtime activation + feature state
├── view.ts               # BasaltView lifecycle + view-state provider
├── viewController.ts     # Orchestration: store, camera, renderers, session, rAF loop
├── viewDocument.ts       # DocumentAuthority lease/CAS/flush/conflict session
├── viewFit.ts            # Initial fit, restore, line anchor, bench ready
├── viewDom.ts            # Wrapper, dot grid, world layer, conflict banner
├── viewChrome.ts         # Chrome sync projection
├── viewActions.ts        # Node/edge/group/color/align actions
├── viewTransfer.ts       # Typed clipboard, paste, file drop
├── viewFiles.ts          # File/link node loading and opening
├── viewPickers.ts        # FilePickerSurface note/asset pickers
├── viewMenus.ts          # Edge-drop and context menus
├── viewEnvironment.ts    # Window keys and ResizeObserver wiring
├── viewAutoFit.ts        # Card auto-fit helpers
├── engine/
│   ├── sceneStore.ts     # rbush indexes, adjacency, dirty/moved, history
│   ├── camera.ts         # Viewport center, log2 zoom, damping, zoom-to-bbox
│   ├── snapping.ts       # Object/grid snapping and selection alignment
│   ├── interactions.ts   # Pointer, wheel, keyboard, marquee, resize, connect
│   ├── interactionLayer.ts # Shared resizer/handle/guide/marquee DOM
│   ├── geometry.ts       # BBox, edge anchors, Bezier math
│   └── canvasClipboard.ts # Clipboard payloads, multi-file layout, paste parse
├── render/
│   ├── nodeRenderer.ts   # Virtualized node DOM, LOD, card editor mount
│   ├── edgeRenderer.ts   # Dual-SVG edges, arrows, inline labels
│   └── cardEditor.ts     # Single-card Markdown/CodeMirror editor
├── chrome/
│   ├── chromeHost.ts     # Card dock, controls, edge-drop/context menus
│   └── selectionMenu.ts  # Floating selection actions + color wheel
├── lib/
│   ├── commands.ts       # Active canvas handle + command declarations
│   ├── nodeKinds.ts      # Sizes and JSON Canvas node factories
│   ├── fileType.ts       # Media/file classification
│   ├── colors.ts         # JSON Canvas color -> --sat-* token resolution
│   ├── guidelines.ts     # Snap guideline state
│   ├── canvasRuntime.ts  # Runtime controller facade
│   ├── canvasDrop.ts     # File-tree drop registration/routing
│   ├── canvasFeatureState.ts # Vault-owned active canvas/drop/clipboard state
│   ├── intakeAttachments.ts  # Image/URI attachment persistence helpers
│   ├── benchHook.ts      # Benchmark ready/span/stage hooks
│   └── benchmark.ts      # 50/200/500/1000-card benchmark spec
└── styles/canvas.css     # Native canvas styles (--sat-* tokens only)
```

## Invariants

1. **Persistence goes through `DocumentAuthority`.** `viewDocument.ts` reads via
   `binaryBody.open_canvas_with_rev` and writes via `bytes.save_canvas` with CAS
   revisions. Never
   save before load resolves; flush only dirty state; conflict state renders the
   host banner and resolves through keep-mine/reload.
2. **One owner per leaf.** The controller owns the store, camera, renderers,
   interaction controller, chrome host, rAF loop, and `ResizeObserver`; dispose
   tears all of them down and clears the active canvas handle only if it still
   points at itself.
3. **Tokens only.** Colors come from `--sat-*` variables; no literal colors.
4. **Feature boundary.** `features/canvas` does not import other features; host
   capabilities arrive through `ctx.app` and `CanvasNativeViewServices`.
5. **Canvas is not a vendor island.** It is native TypeScript/DOM. The only
   quarantined React vendor island is Drawing.
