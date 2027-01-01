# Canvas Native Vanilla TS Engine & Obsidian Parity Spec

## 1. Decision & Architectural Goal

Replace Basalt’s `@xyflow/react` vendor island in `features/canvas/` with a **pure Vanilla TypeScript + `rbush` native `BasaltView` engine**, modeled on Obsidian Canvas’s architecture (`recovered/modules/entry.js`, `recovered/inputs/app-1.14.4.css` in `obsidian-bundle-recovered`) while written cleanly in idiomatic Basalt TypeScript.

### Why Option 2 (Native Vanilla TS) over `@xyflow/react`
1. **Architecture alignment (`ARCHITECTURE.md` §4–§5):** First-party Basalt is pure Vanilla TS (`BasaltView` on `leaf.contentEl`, `@workspace/ui` `vanilla-primitive`). Removing Canvas from `vendorEscapeRoot.tsx` leaves only `features/drawing` (Excalidraw) as a quarantined React island and deletes `@xyflow/react` from `apps/desktop/package.json`.
2. **Zero framework impedance:** Obsidian’s interaction model (single shared 8-way resizer + proximity handle layer, dual-SVG edge hit/display paths, endpoint drag-to-detach/delete, 10-node/frame `virtualize()` culling, `rAF` camera damping, group `zIndex = -width * height`, content-blocker overlays) maps directly to DOM + SVG + `rbush` without fighting ReactFlow or Babel/React Compiler.
3. **Full agent legibility:** Building Canvas chrome (`CanvasCardMenu`, `CanvasControls`, `CanvasSelectionMenu`, `CanvasEdgeDropMenu`, `CanvasContextMenu`) on `@workspace/ui` `vanilla-primitive` makes every Canvas control natively visible to `ui_snapshot` and `ui_act`.

### Preserved & Reused Pure-TS Modules
Existing pure TypeScript modules in `features/canvas/lib/` carry over (or tighten in place) without rewriting:
- JSON Canvas types (`types.ts`), color resolution (`colors.ts`), node defaults (`nodeKinds.ts`), file-type classification (`fileType.ts`), attachment intake (`intakeAttachments.ts`), command registration (`commands.ts`), `FilePickerSurface` (`@workspace/ui/components/file-picker`), and CodeMirror 6 (mounted directly without a React wrapper).
- Workspace overlay header (`headerMode: "overlay"`, `leafSurface: "canvas"`, visible `[data-basalt-leaf-title-row]` with inline rename) stays intact in `workspace.css` and `LeafHeaderHost`.

---

## 2. Deep-Module Architecture (`codebase-design`)

Canvas is organized into **six deep modules** with narrow interfaces, clear seams, and high locality. Every pure-logic module (`CanvasSceneStore`, `CanvasCamera`, `snapping`) has zero DOM dependency and is unit-tested directly through its interface.

| Module | Path | Interface (External Seam) | Hidden Implementation |
| --- | --- | --- | --- |
| `CanvasSceneStore` | `features/canvas/engine/sceneStore.ts` | `load`, `serialize`, `mutate`, `getNode`, `getEdge`, `getEdgesForNode`, `queryRect`, `getContainingNodes`, `undo`, `redo`, `overrideHistory`, `subscribe` | `nodes`/`edges` Maps, two `rbush` R-tree indexes (`nodeIndex`, `edgeIndex`), `edgeFrom`/`edgeTo` adjacency multimaps, `moved`/`dirty` sets, 100-entry history ring |
| `CanvasCamera` | `features/canvas/engine/camera.ts` | `setViewport`, `panBy`, `zoomBy`, `zoomToBbox`, `zoomToFit`, `zoomToSelection`, `panIntoView`, `posFromDom`, `domFromPos`, `getViewportBBox`, `gridSpacing`, `tick`, `getState` | `x/y/zoom/scale` + `tx/ty/tZoom` targets, `0.984 ** dt` `rAF` damping, zoom-to-cursor math, `[-4, 1]` clamp, adaptive dot grid spacing, `--zoom-multiplier` |
| `CanvasInteractionController` | `features/canvas/engine/interactions.ts` | `attach(wrapperEl, deps)`, `setReadonly`, `setOptions`, `destroy` | `handleDragWithPan` (30px edge auto-pan), Space/middle/right pan, wheel vs. trackpad pinch, marquee select, selection/group/duplicate drag, 5-point `snapToObjects` + `snapToGrid`, shared 8-way resizer + proximity handle layer, edge reconnect/drop, keyboard/clipboard/file-drop |
| `CanvasNodeRenderer` | `features/canvas/render/nodeRenderer.ts` | `sync(visible, dirty, state)`, `focusNode`, `startEditing`, `blurAll`, `destroy` | Virtualized DOM pool (10 newly attached nodes/frame cap, sole selected node protected), LOD zoom breakpoint (`-1.7`), `.canvas-node-content-blocker`, direct CM6 mount, media aspect-fit, floating `.canvas-node-label`, group `zIndex = -width * height` |
| `CanvasEdgeRenderer` | `features/canvas/render/edgeRenderer.ts` | `sync(visible, dirty, selection)`, `editLabel`, `destroy` | Dual SVG layers (`edgeContainerEl`, `edgeEndContainerEl`), `24px` interaction path + `2px` (`5.5px` hover/focus) display path, `7px` offset + `[70, 150]` cubic bezier, `fromEnd`/`toEnd` arrow polygons, inline `contenteditable` `.canvas-path-label` |
| `CanvasChromeHost` | `features/canvas/chrome/chromeHost.ts` | `mount(wrapperEl, actions)`, `sync(state)`, `showEdgeDropMenu`, `showContextMenu`, `destroy` | `@workspace/ui` `vanilla-primitive` overlays: bottom 3-button `CanvasCardMenu`, right 4-group `CanvasControls` + Quick Settings, floating `CanvasSelectionMenu` (color wheel, align, line direction, label, group bg), `CanvasEdgeDropMenu`, `CanvasContextMenu`, `FilePickerSurface` |

**Host Integration Seam (`features/canvas/view.ts` + `runtime.ts`):**
- Implements native `BasaltView` mounted on `leaf.contentEl` by `ViewHost` (same lifecycle as Editor, Graph, Bases, Kanban: `onShow`, `onHide`, `updateState`, `dispose`).
- Owns `DocumentAuthority` lease/CAS/flush/conflict handling and `ViewStateRegistry` (`{ type: "canvas", x, y, zoom }`, with legacy `{ pan, zoom }` read compatibility).

---

## 3. Exact Behavioral & Performance Spec (Obsidian Parity)

### 3.1 Camera, `rAF` Loop & Adaptive Grid (`CanvasCamera`)
- **Coordinates:** `(x, y)` is the world coordinate at viewport center; `zoom = log2(scale)`, `scale = 2 ** zoom`, clamped to `[-4, 1]` (`0.0625`–`2.0`).
- **Damping (`tick(now)`):** `o = 0.984 ** dt`, `a = 1 - o` (or `a = 1` when `finishViewportAnimation` is set for trackpad/smooth-scroll). Snap epsilon `0.01`.
- **DOM transform:** `translate(${w / 2}px, ${h / 2}px) scale(${scale}) translate(${-x}px, ${-y}px)`.
- **Zoom-to-cursor:** Wheel zoom-in anchors under pointer (`x -= domX / newScale - domX / oldScale`); wheel zoom-out zooms toward viewport center.
- **Wheel vs. trackpad:** `ctrlKey || metaKey || space` triggers zoom (`delta = -deltaY / 300`, `×2` on macOS non-integer pinch); otherwise pan (`delta / scale * 0.93`, `Shift` maps vertical wheel to horizontal). Trackpad events bypass damping (`finishViewportAnimation = true`); discrete mouse ticks keep damping.
- **`zoomToBbox(bbox)`:** `scale = clamp(min(w / (1.1 * bboxW), h / (1.1 * bboxH)), 0.0625, 1.0)` (**never zooms past `100%`**), centers on bbox center. Waits via `ResizeObserver` until `nodes.length > 0 && w > 0 && h > 0` before initial fit; skips when non-default persisted `viewState` or `tab.line` is present.
- **`panIntoView(bbox, pad = gridSpacing)`:** Expands by `pad`; calls `zoomToBbox` if larger than viewport, else nudges minimally inside viewport.
- **Adaptive dot grid:** `zoom < -3.3` → `160`; `< -2.16` → `80`; `< -0.91` → `40`; else `20`. SVG `<pattern>` circle radius `0.7`.
- **Zoom-invariant chrome:** On settle (and threshold cross), writes `--zoom-multiplier: Math.sqrt(1 / scale)` on `.canvas-wrapper` and toggles `.mod-zoomed-out` when `zoom <= -1.7`.

### 3.2 Spatial Index, Dirty Flush & Virtualization (`CanvasSceneStore` + `CanvasNodeRenderer`)
- **Indexes:** Two `rbush` trees (`nodeIndex`, `edgeIndex`) caching each item’s `bbox`, plus `edgeFrom` / `edgeTo` adjacency multimaps.
- **`moved` / `dirty` pipeline:** Moving a node adds all incident edges (`getEdgesForNode`) to `moved`, updates `rbush` entries once per frame, and renders only attached items in `dirty` (off-screen dirty items stay queued until re-attached).
- **`virtualize()`:**
  - Queries exact `getViewportBBox()` against `nodeIndex` and `edgeIndex`.
  - **10-node/frame attachment budget:** Already-attached nodes stay free; newly visible nodes attach at most `10` per frame and schedule another `rAF` if more remain.
  - **Editing protection:** If `selection.size === 1` and that item is a node, it is never detached while selected/editing.
  - **LOD zoom breakpoint (`-1.7`):** When `zoom <= -1.7 && !isEditing`, text and markdown-file cards swap heavy children for lightweight `.canvas-node-placeholder` (images, videos, and web links stay mounted).

### 3.3 Nodes, Resizers & Proximity Handles (`CanvasNodeRenderer` + `CanvasInteractionController`)
- **Defaults:** `TEXT = 250×60`, `FILE = 400×400`, `LINK = 400×400` (`640×360` video URLs), `GROUP = 400×400`, `MIN_DIM = 50×50`.
- **Media auto-fit:** On image/video load (`naturalWidth`/`videoWidth`), sets `aspectRatio = w / h`, shrinks box to `{ min(w0, h0 * ar), min(h0, w0 / ar) }`, and calls `overrideHistory()` (no extra undo step). Audio resizes height to `clientHeight || 42`.
- **`zIndex`:** Normal nodes increment monotonically (sole selected elevated to `zIndexCounter + 1`); groups use `Math.round(-width * height)` so larger groups always sit behind smaller groups and behind all cards.
- **Group labels:** Groups default to `"Untitled group"`. Creating a group from Add group or Create group selects only the new group and focuses its label with all text selected for immediate naming. Double-clicking the label or choosing **Edit label** edits it inline; Enter/blur commits. Empty labels stay hidden unless editing and are omitted from serialization when cleared.
- **Content blocker:** Unfocused contentful cards render `.canvas-node-content-blocker` so first click selects the card instead of trapping clicks inside editors/iframes; hidden on `.is-focused:not(.is-dragging)`.
- **Single shared interaction layer:** One `.canvas-node-interaction-layer` (not duplicated per node) retargeted on `rAF`-throttled `pointermove` via `hitTestNode(pointer, 8 / scale)`.
  - Contains 8 invisible `.canvas-node-resizer` hitboxes (`20px * --zoom-multiplier` thick) with cursor feedback; `dblclick` on `bottom`/`right` auto-fits card height/width.
  - The 4 edge resizers each contain a `.canvas-node-connection-point` dot revealed purely via CSS `.canvas-node-resizer:hover .canvas-node-connection-point::after { opacity: 1 }`.
  - Multi-select wraps the selection bbox (`+10px` pad) with 8-way group resizers (`Shift` toggles aspect-ratio lock).
- **Card materiality (`basalt-design-engineer`):** `1px solid var(--sat-layout-border)`, `bg-[var(--sat-editor-background)]`, `rounded-[var(--sat-radius-md)]`, `--sat-shadow-md`; selected uses `0 0 0 2px var(--sat-accent-primary)`; themed uses `color-mix(in oklch, color 70%, transparent)` border + `7%` content tint (`10%` for groups); floating `.canvas-node-label` above top-left; CM6 card editor with `16px 20px` padding and `--sat-editor-font-size`.

### 3.4 Edges & Inline Edge Labels (`CanvasEdgeRenderer`)
- **Dual SVG layers:** `edgeContainerEl` (`<g>` with `path.canvas-interaction-path` at `24px * --zoom-multiplier`, `pointer-events: stroke`, and `path.canvas-display-path` at `2px * --zoom-multiplier`, `5.5px` on hover/focus) + `edgeEndContainerEl` (arrow polygons `0,0 6.5,10.4 -6.5,10.4` rotated by side `top:180 / bottom:0 / left:90 / right:270` and scaled by `--zoom-multiplier`).
- **Bezier math:** Pulls each endpoint outward by `7px` along side normal; control distance `clamp(dist / 2, 70, 150)`. Endpoints with `end === "none"` prepend/append the `7px` straight segment back to the card edge.
- **Endpoint drag / reconnect / delete:** `pointerdown` on an attached edge picks the closer endpoint (`from` vs `to`), swaps it to a transient dummy target, snaps to intersecting nodes within `15 / scale` (excluding opposite endpoint and ancestor/descendant groups), and **deletes the edge if dropped on empty space**.
- **New edge drop menu:** Dragging from a node connection point to empty space opens `CanvasEdgeDropMenu` (`Add card`, `Add note from vault`, `Add media from vault`); dismissing removes the temporary edge.
- **Inline edge labels:** Clicking an already-solely-selected edge (or choosing `Edit label`) mounts/focuses `.canvas-path-label` (`contenteditable`) at Bezier `t = 0.5`; empty text on blur destroys the label element.

### 3.5 Drag, Snap, History, Clipboard, Keyboard & Read-Only
- **`handleDragWithPan`:** `30px` inward viewport margin; overflow clamped to `[-40, 40]`, panning by `overflow * (0.5 / Math.sqrt(scale))` at 60Hz.
- **Selection drag:** Dragging a group drags all contained nodes; `Shift` locks dominant axis; `Alt` (macOS) / `Ctrl` (Linux/Win) live-toggles duplicate-drag with ghost proxies; holding snap-override disables snapping.
- **Snapping:** `snapDistance = Math.ceil(15 / scale)`. `snapToObjects` checks 5 points per bbox (4 corners + center; groups snap to groups, cards to cards) and renders SVG snap guidelines; unmatched axes fall back to `snapToGrid` (`gridSpacing`).
- **History:** 100-entry snapshot ring with 250ms leading-edge debounce for drags/typing, immediate push for discrete edits, and `overrideHistory()` for automatic aspect-fit resizes.
- **Clipboard & multi-file drop:** Copy uses `"obsidian/canvas"` MIME (`{ nodes, edges, center }`, only edges with both endpoints selected); paste centers at viewport center with fresh IDs. Multi-file drop lays out in 10-column grid with `45px` gaps.
- **Keyboard:** `Mod+Z`, `Mod+Shift+Z`/`Mod+Y`, `Mod+A` (nodes only), `Shift+1` (fit), `Shift+2` (selection), `Arrow` / `Shift+Arrow` (`1×` / `5×` `gridSpacing` nudge — fixing Obsidian's `down` axis bug), `Delete`/`Backspace`, `Escape`, `Space` hold-to-pan.
- **Read-only mode:** Adds `.mod-readonly`, swaps gear icon to lock, blocks mutations/editing/drag while allowing pan, zoom, selection, and `Shift+1`/`2`.

### 3.6 Floating Chrome (`CanvasChromeHost` — `@workspace/ui` `vanilla-primitive`)
- **Bottom-center `CanvasCardMenu`:** 3 draggable buttons (`Add card`, `Add note from vault`, `Add media from vault`), `40×40`, `20px` icons, `-translate-y-0.5` hover lift.
- **Top-right `CanvasControls`:** 4 raised groups below `⋮`: `[Quick Settings / Lock]`, `[+ / Reset / Fit / -]`, `[Undo / Redo]`, `[Help ?]`. Quick Settings menu toggles **Snap to grid**, **Snap to objects**, and **Read-only**.
- **Floating `CanvasSelectionMenu`:** Anchored above selection (clamped inside viewport; hidden while dragging, resizing, or editing a card, but stays visible while editing a single group label):
  - Common: **Delete**, **Color** (popover **below** toolbar: gray Clear circle + 6 presets `"1"`–`"6"` + rainbow `<input type="color">` wheel), **Zoom to selection**.
  - Multi-node: **Create group** (`+20px` pad), **Align / Arrange / Distribute / Justify** dropdown.
  - Single group: **Align / Arrange / Distribute / Justify** (on contained nodes), **Edit label**, **Background image** (cover / ratio / repeat).
  - Edges: **Line direction** (`none/none`, `none/arrow`, `arrow/arrow`), **Edit label**, **Remove label**.
  - Single editable card: **Edit**.
- **Context menu:** Background (Add card/note/media/link/group, Paste), Node (Edit, Convert to file for text, Group, Delete), Edge (Edit label, Follow connection, Delete).

---

## 4. Implementation Phases

1. **Phase 1 — Pure-TS Core (`CanvasSceneStore`, `CanvasCamera`, `snapping`):** *(Done in `75c9faf8c`)*
   - Add `rbush` (+ `@types/rbush`) to `apps/desktop/package.json`.
   - Build `engine/sceneStore.ts`, `engine/camera.ts`, `engine/snapping.ts` with full Node unit tests (`sceneStore.test.ts`, `camera.test.ts`, `snapping.test.ts`).
2. **Phase 2 — Native Renderers & `BasaltView` Host (`CanvasNodeRenderer`, `CanvasEdgeRenderer`, `view.ts`):** *(Done in `75c9faf8c`)*
   - Build virtualized DOM node renderer (including native CM6 card editor mount and media aspect-fit) and dual-SVG edge renderer (with inline `contenteditable` labels).
   - Build `features/canvas/view.ts` (`BasaltView`) wired to `DocumentAuthority` and `ViewStateRegistry`.
3. **Phase 3 — `CanvasInteractionController`:** *(Done in `75c9faf8c` + `7fda3bf0d`)*
   - Implement `handleDragWithPan`, Space/middle/right pan, wheel/pinch zoom, marquee selection, selection/group/duplicate drag + snapping guidelines, snap-override modifier (`Alt` / `Ctrl` on macOS), shared 8-way resizer + proximity handle layer, edge drag/reconnect/delete with ancestor/descendant group exclusion, keyboard, clipboard, and multi-file drop.
4. **Phase 4 — `CanvasChromeHost` (`vanilla-primitive`) & Cutover:** *(Done in `75c9faf8c` + `7fda3bf0d`, except view registration cutover in Phase 5)*
   - Build native `CanvasCardMenu`, `CanvasControls` (+ Quick Settings with `"lock"` icon), `CanvasSelectionMenu` (single-edge Bezier-center anchor, color wheel below toolbar), `CanvasEdgeDropMenu`, `CanvasContextMenu`, and `FilePickerSurface` wiring.
   - Delete all React/XYFlow files in `features/canvas/`, remove `@xyflow/react` from `apps/desktop/package.json`, and remove `features/canvas/` from the React allowlist in `scripts/checks/check-ui-contract.mjs` and `oxlint-plugins/basalt-architecture.mjs`.
   - Add `chrome/chromeHost.agent.test.ts` parity test for Canvas chrome controls.
5. **Phase 5 — Multi-Select Group Resizers & View Registration Cutover:** *(In progress)*
   - Wire `.canvas-selection.mod-group-selection` (`+10px` pad, 8 invisible `.canvas-node-resizer` handles, proportional scaling, `50×50` min clamp, `Shift` aspect-ratio lock toggle, defer single-node interaction layer on multi-selected node hover).
   - Move `createCanvasViewDescriptor` out of `app-shell/vendorViews.ts` into `features/canvas/runtime.ts`, register it in `app-shell/registrations.ts`, and remove `createCanvasVendorView` + `"canvas"` from `app-shell/vendorViews.ts`.

---

## 5. Verification & Acceptance Criteria

- **Machine gates:** `bun run lint` (`check-tokens`, `check-ui-contract`, `check-workspace-css-contract`, `check-package-dependencies`), `cd apps/desktop && bun run typecheck`.
- **Bounded tests:** `sceneStore.test.ts`, `camera.test.ts`, `snapping.test.ts`, `nodeRenderer.test.ts`, `edgeRenderer.test.ts`, `interactions.test.ts`, `chromeHost.test.ts`, `nativeChrome.test.ts`, plus `.agent.test.ts` parity for Canvas chrome controls.
- **Live visual & agent parity (`agent:screenshot` in `Basalt` dark & `Alabaster` light + `ui_snapshot`):**
  1. Zero React/XYFlow runtime in Canvas; `ui_snapshot` sees Canvas chrome controls natively.
  2. Top-left `← → <Canvas Name>` (inline rename), top-right `⋮`, bottom-center 3-icon dock, right-side 4-group controls with Quick Settings.
  3. Opening a single-note canvas centers the `400×400` card at `<= 1.0` zoom; edges can be dragged, reconnected, dropped-to-delete, direction-toggled, and inline-labeled cleanly.
  4. Hovering near a card edge reveals only the single nearest handle via the shared interaction layer; selecting a card floats `CanvasSelectionMenu` with the Obsidian color wheel below it.
