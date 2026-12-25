# Basalt Canvas Feature (`features/canvas`)

> **Architectural Reference & Contributor Guide**  
> Adheres to [ADR-011 (Registry-Driven Workbench)](../../../../../../docs/adr/foundations/0011-workbench-registry.md) and [ADR-028 (Infinite Canvas)](../../../../../../docs/adr/spatial-views/0028-canvas-and-drawing.md).

---

## 1. Overview & Purpose

The **Canvas** feature provides a freeform 2D spatial workspace for thinking, mind-mapping, and note arrangement.

It targets the open **JSON Canvas v1.0** specification (`.canvas` files) — a deliberate subset, self-described as such in `types.ts` (unknown node types round-trip verbatim through `UnknownCardNode`, so foreign documents never lose data).

---

## 2. High-Performance Architecture: Note Rendering & Interactions

```
                  ┌──────────────────────────────────────────────┐
                  │          Canvas View (React Flow)            │
                  │ IntersectionObserver content virtualization  │
                  └──────────────────────┬───────────────────────┘
                                         │
                 ┌───────────────────────┴───────────────────────┐
                 ▼                                               ▼
     [ Blurred / Inactive Cards ]                     [ Single Focused Card ]
   ─────────────────────────────────               ─────────────────────────────
   • Lightweight Markdown Renderer                 • Active Editor Mounted
   • Pure DOM (HTML: <h1>, <ul>, <input>)          • CodeMirror or styled input
   • Fast, zero CodeMirror overhead                • Inline [[ autocomplete popup
   • Checkbox clicks toggle markdown in place      • Floating action toolbar on top
```

### Why We Do NOT Mount Full Editors on Every Card

Mounting a full CodeMirror 6 instance on every note card across an infinite canvas of 100+ cards destroys WebView memory and frame rates (dropping pan/zoom to 20fps).

To ensure **Obsidian-class 60fps performance**:

1. **Lightweight Display Mode (Inactive Cards)**:
   - Inactive cards render lightweight, sanitized Markdown DOM elements styled using `--sat-*` tokens.
   - Headings get prose typography sizing and accent colors.
   - Task lists (`- [ ]`) render as clickable checkboxes that update the underlying Markdown without entering full edit mode.
2. **Single Active Editor on Edit**:
   - Double-clicking or clicking "Edit" mounts the live editor on _only the single focused card_.
   - Only one active editor instance exists at any time.
3. **Viewport Virtualization**:
   - Node shells remain mounted while a shared `IntersectionObserver` swaps off-screen editor, markdown, media, and iframe bodies for `.canvas-node-placeholder` elements. Selected and edited nodes stay loaded; active video/audio nodes remain mounted during playback. React Flow's built-in whole-node culling stays disabled so placeholders preserve node geometry and handles.
4. **Obstacle-Aware Edge Routing**:
   - Edges whose direct Bezier bounds intersect another node route around expanded node rectangles with 20px clearance and rounded orthogonal corners. Endpoint handles remain perpendicular and clamp to 70–150px; if overlapping nodes block every clamped endpoint, the router falls back to a direct edge because no collision-free path exists for those anchors.
5. **Wikilink `[[ ]]` Autocompletion**:
   - Typing `[[` inside an active card triggers an inline popover dropdown connected to `invoke("autocomplete_links")`.
   - Keyboard accessible (`Up`/`Down`/`Enter`), inserting `[[Target Note]]`.
6. **Floating Card Toolbar**:
   - Selected cards display a contextual action bar:
     - 🗑️ Delete node and connected edges
     - 🎨 Color palette (sets JSON Canvas color `1`–`6` or custom)
     - 🔍 Zoom to fit card
     - ✏️ Edit mode toggle

---

## 3. Architectural Data Flow

```
                     ┌───────────────────────────────┐
                     │ .canvas File (JSON on Disk)   │
                     └───────────────┬───────────────┘
                                     │ open_canvas / save_canvas
                                     ▼
                     ┌───────────────────────────────┐
                     │  host IPC / Rust backend     │
                     │  crates/basalt-canvas (Schema)│
                     │  crates/basalt-vault (I/O)    │
                     └───────────────┬───────────────┘
                                     │ JSON string
                                     ▼
                     ┌───────────────────────────────┐
                     │        lib/mapper.ts          │
                     │ mapToXYFlow / mapToCanvasDocu…│
                     └───────────────┬───────────────┘
                                     │ CanvasXYNode[] & Edge[]
                                     ▼
                     ┌───────────────────────────────┐
                     │    CanvasView (React Flow)    │
                     │  Nodes, Edges, Gestures, Pan  │
                     └───────────────────────────────┘
```

### Clarification: File Watcher vs. Auto-Save

- **`VaultWatcher` (Rust crate `basalt-vault`)**: A background file-system observer using `notify`. It watches disk events to reload external modifications (e.g., git checkouts, third-party edits). It **never** auto-saves or flushes in-memory frontend changes to disk.
- **Frontend Auto-Save (`CanvasView`)**: The frontend holds live graph state in React Flow. Any user interaction (moving cards, resizing, typing, connecting arrows) marks the tab as dirty (`services.markTabDirty(tab.id, true)`), runs a debounced timer (500ms), and calls `invoke("save_canvas", ...)`. On success, the tab is marked clean (`services.markTabDirty(tab.id, false)`).

---

## 4. Directory Layout

```
features/canvas/
├── index.ts                    # Barrel — the only legal import surface
├── types.ts                    # JSON Canvas v1.0 TypeScript definitions (CanvasDocument, CanvasNode, CanvasEdge)
├── components/
│   ├── CanvasView.tsx          # Primary leaf component registered in leafRegistry
│   ├── CanvasToolbar.tsx       # Floating action toolbar (Add card, note, media, web link, group)
│   ├── CanvasContextMenu.tsx   # Right-click context menu (canvas background & node actions)
│   ├── CanvasCardEditor.tsx    # Single focused card — mounts the live editor + [[ autocomplete
│   ├── GuidelineLines.tsx      # SVG overlay rendering smart snapping lines
│   ├── NotePickerModal.tsx     # Note instance of the shared file picker
│   └── AssetPickerModal.tsx    # Asset instance of the shared file picker, with kind chips
├── lib/
│   ├── mapper.ts               # Bidirectional translation: JSON Canvas <-> @xyflow/react
│   ├── mapper.test.ts          # Unit tests for projection logic & ghost exclusion
│   ├── colors.ts               # Resolves Canvas color indices (1-6) and hex to --sat-* tokens
│   ├── guidelines.ts           # Smart alignment algorithm (calculates horizontal/vertical snaps)
│   ├── nodeKinds.ts            # CanvasNodeKind registry — geometry/create/accepts per kind,
│   │                           #   assembleNodeTypes() memoized, invalidated on registration
│   ├── scene.ts                # SceneCore verbs + the CanvasScene store shape
│   ├── clipboard.ts            # Intake router — routeExternalContent over ExternalContent
│   ├── connections.ts          # Edge connection rules
│   ├── canvasDrop.ts           # External drag/drop intake
│   ├── nodeChanges.ts          # ReactFlow onNodesChange reducer
│   ├── createNodes.ts          # Node construction helpers
│   ├── commands.ts             # Canvas workbench commands (zoom to fit, reset view, …)
│   ├── CanvasContext.ts        # React Context — { updateNodeData, saveNow }
│   ├── bezier.ts               # Clamped Bezier edges and canvas node obstacle geometry
│   └── route.ts                # Orthogonal A* paths around node bounds
├── hooks/
│   ├── useCanvasScene.ts       # Single entry point: state + persistence + guidelines +
│                               #   selection + clipboard, over SceneCore
│   └── useCanvasNodeVisibility.ts # Shared IntersectionObserver for node-body virtualization
├── nodes/
│   ├── TextCardNode.tsx        # Markdown text card with inline double-click editing
│   ├── FileNode.tsx            # Embedded note (.md) or media (images, video, audio, pdf)
│   ├── FileNodeContent.tsx     # File card header and content shell
│   ├── FileNodeBody.tsx        # Markdown, media, and off-screen placeholder rendering
│   ├── GroupNode.tsx           # Visual bounding container for grouping cards
│   ├── LinkNode.tsx            # External URL link preview card with inline URL editing
│   ├── GhostCardNode.tsx       # Obsidian UX: ghost preview card when stretching arrows
│   ├── UnknownCardNode.tsx     # Foreign node types round-trip verbatim (no data loss)
│   └── CardHandles.tsx         # Shared 4-sided connection handles (top, bottom, left, right)
└── edges/
    └── CanvasEdge.tsx          # Clamped Bezier handles with node-obstacle routing
```

---

## 5. Critical Invariants & Rules for AI Agents

> 🚫 **NEVER BREAK THESE INVARIANTS**

### 1. The Persistence Guard Rules (`isLoadedRef` & `isDirtyRef`)

Canvas documents are loaded asynchronously over the host bridge (`invoke("open_canvas")`).
The guards live in the host **`DocumentAuthority`** (`@workspace/app-api`)
behind the native document-lease adapter and are reached through
`useCanvasDocument` — canvas does not re-implement them.

- **Rule A (`isLoadedRef`)**: NEVER save or flush state before `open_canvas` has resolved and loaded the existing nodes. Otherwise, initial empty arrays (`[]`) will overwrite and wipe the user's `.canvas` file!
- **Rule B (`isDirtyRef`)**: NEVER flush on unmount/tab close unless `isDirtyRef.current === true`. Unconditionally flushing on unmount causes race conditions during tab transitions and destroys content.
- **Rule C (`DocumentAuthority` dirty state)**: The canvas document lease owns dirty tracking — dirty on edit, clean after a successful save. It renders the dirty dot in the tab strip and prevents accidental tab closing. Don't hand-roll it in canvas.

### 2. The Four-Layer Architecture Rule

Per repo-wide `AGENTS.md`:

- `features/canvas` **MUST NEVER** import directly from other features (e.g., `features/tabs`, `features/vault`, `features/editor`).
- Access host capabilities strictly through the injected `VendorViewContext` / `ctx.app` ports from `@workspace/app-api`.

### 3. Theming & Token Rule

Per [ADR-001](../../../../../../docs/adr/ui-layout/0001-design-tokens.md):

- **NEVER** hardcode hex colors or raw Tailwind colors (e.g. `bg-blue-600`, `border-gray-700`).
- **ALWAYS** use `--sat-*` theme variables (e.g. `var(--sat-surface-1)`, `var(--sat-layout-border)`, `var(--sat-accent-primary)`).
- When resolving JSON Canvas color numbers `1` through `6`, use `resolveCanvasColor()` in `lib/colors.ts`.

---

## 6. Extending Nodes & Components

When adding a new node type:

1. Create `nodes/YourNode.tsx` using `memo(...)` and `@xyflow/react`'s `NodeProps<CanvasXYNode>`.
2. Include `<NodeResizer onResizeEnd={() => canvas.saveNow()} />` if resizable.
3. Include `<CardHandles ... />` for connecting arrows.
4. Register the kind in `lib/nodeKinds.ts` (its `nodeTypes` key, geometry, `accepts`, `createFromPayload`). `CanvasView.tsx` calls `assembleNodeTypes()`, which memoizes and invalidates on registration — do not add a `nodeTypes` literal there.
5. Update `mapToXYFlow` and `mapToCanvasDocument` in `lib/mapper.ts` to map the node to/from the JSON Canvas v1.0 spec.

---

## 7. Vendor Quarantine & Agent Coverage Limits

Canvas runs as a lazy React vendor island (`@xyflow/react`) mounted behind a native `BasaltView` adapter in the single host React escape root (`VENDOR_AGENT_COVERAGE_LIMITS` in `shared/components/VendorViewProps.ts`).

- **Covered agent surfaces:** none inside the Canvas vendor island. Host-owned shell chrome outside the island (tabs, ribbon, status bar, host overlays) remains agent-legible through vanilla primitives.
- **Uncovered island controls:** `CanvasToolbar` actions, `NotePickerModal` / `AssetPickerModal` vendor picker controls (plain HTML through `lib/vendorUi.tsx`, not the deleted `FilePickerSurface`), `CanvasContextMenu` items, `CanvasConflictBanner` actions, and node/`LinkNode` inline form controls render plain HTML with zero `@ui-sdk/core` descriptors.
- **Uncovered upstream internals:** XYFlow pointer drag/pan/box-select gestures, edge handle drag-to-connect, and `NodeResizer` corner drag handles do not emit `@ui-sdk/core` agent descriptors.
