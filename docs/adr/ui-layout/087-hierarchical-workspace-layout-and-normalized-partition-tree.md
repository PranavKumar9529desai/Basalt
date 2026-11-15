# ADR-087: Hierarchical Workspace Layout & Normalized Partition Tree — Obsidian-Class Containment, Direct-DOM Sash Resizing, & Windowed Stack Virtualization

- **Status:** Accepted (2026-10-26)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, React 19 Engine, Chromium Runtime, Obsidian Recovered Architecture, VS Code Grid Benchmarks

---

## Context and Problem Statement

Basalt's workspace layout subsystem (`apps/desktop/src/renderer/app-shell/WorkspaceLayout.tsx`, `apps/desktop/src/renderer/features/tabs/`, and `packages/ui/src/components/dock/`) was constructed through layered iterations that introduced severe performance degradation, state synchronization bugs, and layout thrashing:

1. **High-Frequency Mousemove State Thrashing on Sash Resizing (`SplitPane.tsx:54-72`, `DockPanel.tsx:32-53`):**
   Every single `mousemove` event during split or dock sash dragging invoked `resizeSplit` or `dockSetWidth` in Zustand. This executed an immutable tree traversal (`mapSplit`), mutated state, and incremented `persistVersion`. At 60–144 Hz, the entire React virtual DOM tree recursively re-rendered, while the workspace snapshot debounce timer continuously reset. This produced visible sash stutter and dropped frames.

2. **The "Flat-Tree" Ambiguity & Tab Container Smearing:**
   In the legacy layout tree (`LayoutNode = LeafNode | SplitNode`), a `LeafNode` tracked tab IDs, but tab models lived in a disconnected global dictionary `s.tabs`. This smeared the boundary between a pane (a container of tabs) and a leaf (a single view host), making it impossible to enforce structural invariants (e.g. empty pane auto-pruning, single-child split collapse).

3. **Tab Drag-and-Drop Hoisted Tree Churn (`PaneRenderer.tsx:34-36`):**
   `PaneRenderer` (the root of the split layout tree) directly subscribed to `useTabDnD()`. Because `useTabDnD` updates pointer coordinates `(x, y)` at 120 FPS, the entire split tree and every mounted editor re-rendered virtual DOM during tab dragging simply to display the floating drag pill.

4. **The Chromium "Iframe Mouse-Eating" Freeze (Plugin Leaves, ADR-050):**
   When dragging a tab across a sandboxed plugin iframe (`PluginIframeLeaf`), Chromium captured pointer events inside the iframe document, causing the host window to permanently lose `pointermove` and `pointerup` events and freezing the drag in mid-air.

5. **Un-virtualized Stacked Sliding Tabs (The 20-Tab Memory Trap, `StackedTabsContainer.tsx:46-60`):**
   In Andy Matuschak stacked sliding mode, every tab in `tabIds` was mounted directly into the DOM with CSS `display: none` (`contain: strict`). While this averted browser paint passes, all 20 CodeMirror 6 editor instances, Lezer AST syntax trees, and decoration pipelines remained alive in V8 memory, consuming 400 MB–800 MB of RAM in a single pane.

6. **Floating Window Controls & Hardcoded Platform Padding Leaks (`WorkspaceLayout.tsx:213-241`):**
   `WindowControls` and the right dock toggle floated in an `absolute top-0 right-0 z-30` overlay. To avoid occluding tab headers, `TabsBar` and `DockGroup` injected hardcoded platform padding strings (`pr-[174px]`, `pr-[40px]`). Resizing the right dock below 174px caused window caption buttons to overlap dock tabs and header actions.

---

## Decision

We replace the legacy layout implementation with an **Obsidian-Class Strict Containment Hierarchy** powered by a **Flat Normalized Partition Tree** and **Direct-DOM High-Frequency Decoupling**:

```
┌────────────────────────────────────────────────────────────────────────┐
│                              WORKSPACE                                 │
│        (Grid: Ribbon · LeftSidedock · RootSplit · RightSidedock)       │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                           WORKSPACE SPLIT                              │
│              (Direction: horizontal | vertical · Sashes)               │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                           WORKSPACE TABS                               │
│              (TabsBar · StackedSpines · ActiveTab Pointer)             │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                           WORKSPACE LEAF                               │
│         (LeafHeader · View Host: Markdown, Canvas, Graph, Kanban)      │
└────────────────────────────────────────────────────────────────────────┘
```

### 1. The Strict 4-Tier Component Hierarchy
- **`Workspace`** (`app-shell/Workspace.tsx`): Replaces `WorkspaceLayout.tsx`. Governs the primary grid: `LeftRibbon`, `LeftSidedock`, `RootSplit`, `RightSidedock`, `RightRibbon`, and `StatusBar`.
- **`WorkspaceSplit`** (`features/tabs/components/WorkspaceSplit.tsx`): Manages vertical or horizontal splits with normalized partition fractions ($\sum \text{sizes}_i = 1.0$). Owns sashes and two-phase resizing.
- **`WorkspaceTabs`** (`features/tabs/components/WorkspaceTabs.tsx`): The canonical pane container. Owns tab bar headers, active tab index, and stacked sliding spines.
- **`WorkspaceLeaf`** (`features/tabs/components/WorkspaceLeaf.tsx`): The view host. Renders `LeafHeader` and the active view component (`EditorView`, `CanvasView`, `GraphView`, etc.).

### 2. Flat Normalized Partition Tree (Relational Model)
To eliminate $O(N)$ deep recursive cloning and selector invalidations, layout state is modeled as flat relational records:

```typescript
export interface NormalizedWorkspaceLayout {
  splits: Record<SplitId, {
    id: SplitId;
    parentId: SplitId | "root";
    orientation: "horizontal" | "vertical";
    children: Array<{ id: SplitId | PaneId; type: "split" | "pane"; size: number }>;
  }>;
  panes: Record<PaneId, {
    id: PaneId;
    parentId: SplitId | "root";
    tabIds: TabId[];
    activeTabId: TabId | null;
    isStacked?: boolean;
  }>;
  activePaneId: PaneId;
}
```
*Updating a tab or pane never clones sibling splits or alters split object references.*

### 3. Two-Phase Direct-DOM Sash Resizing
Pointer movements during sash dragging **never invoke Zustand `set()`**.
1. **Interactive Phase (`pointermove`):**
   - The sash element captures the pointer via `setPointerCapture(e.pointerId)`.
   - Computes fractional deltas and directly mutates the adjacent DOM elements' inline styles (`flexGrow`, `flexBasis`, or CSS grid tracks) inside `requestAnimationFrame`.
   - React virtual DOM reconciliation is 100% bypassed; frame rate stays locked to display refresh (144 Hz).
2. **Commit Phase (`pointerup`):**
   - Releases pointer capture.
   - Dispatches a single `commitSplitResize(splitId, finalSizes)` to the store to update the layout model and trigger debounced persistence.

### 4. Global Drag Shield & Isolated DnD Portal
- `useTabDnD` is completely removed from `PaneRenderer`.
- During active drag, cursor coordinates update exclusively the detached `TabDragGhost` portal via `translate3d(x, y, 0)`.
- The moment pointer travel exceeds `DRAG_THRESHOLD_PX` (5px), a transparent **Global Drag Shield** (`fixed inset-0 z-[9999] cursor-grabbing select-none pointer-events-auto`) mounts over the entire viewport, preventing plugin iframes and CodeMirror scroll containers from capturing pointer events.

### 5. Windowed DOM Virtualization for Stacked Sliding Tabs
`StackedTabsContainer` implements sliding window virtualization:
- Full view components (`WorkspaceLeaf` with CodeMirror instances) are mounted **only** for `[activeIndex - 1, activeIndex, activeIndex + 1]`.
- Offscreen stacked tabs render lightweight CSS spine proxies (`StackedTabSpine`).
- Memory footprint drops from 800 MB to $<60\text{ MB}$, eliminating GC pauses during horizontal sliding.

### 6. Structural Window Header Band
WindowControls and dock toggles are moved out of floating `absolute` overlays into a structural, dedicated CSS grid header row. Tab bars and dock groups never apply hardcoded platform padding (`pr-[174px]`).

---

## Invariants

1. **Leaf Minimality & Root Void Guard:** Every leaf in the layout tree must contain $\ge 1$ tab. When the last tab in a leaf closes, the leaf is immediately pruned. *Exception:* If the tree contains only one leaf, it is preserved with `tabIds: []` as the Root Empty Leaf.
2. **Split Branch Degree Constraint:** Every split node must have $\ge 2$ children. If child removal drops the count to 1, the split is collapsed and replaced by its surviving child.
3. **Normalized Partition Geometry:** For every split node with $N$ children:
   $$\sum_{i=1}^N \text{size}_i = 1.0 \pm 10^{-6} \quad \text{and} \quad \text{size}_i \ge \text{MIN\_SIZE\_PERCENT} \ (0.10)$$
4. **DOM Immobility for Sandboxed Leaves:** Sandboxed plugin iframes (`PluginIframeLeaf`) must never be unmounted or re-keyed during sash resizing, dock toggling, or sibling tab switches.
5. **Direct-DOM High-Frequency Isolation:** Sash resizing and tab drag movements must never trigger React state transitions or Zustand dispatches during movement.

---

## Consequences

### Positive
- **Compositor-Speed Resizing:** Split sashes and dock panels resize at a locked 144 Hz without virtual DOM overhead.
- **Deterministic Tree State:** Ghost panes and orphan splits are mathematically eliminated by the immutable normalizer `healLayoutTree`.
- **Zero Iframe Freezes:** Dragging tabs over plugins works reliably without dropped events.
- **Low Memory Overhead:** Stacked sliding tabs maintain flat memory consumption regardless of open tab count.

### Negative / Tradeoffs
- Flat relational layout models require an explicit tree-walker or indexer to serialize to the hierarchical `workspace.json` schema on persistence (handled cleanly in `toWorkspaceSnapshot`).

---

## Amendment (2026-11-16): persisted node identity

**Invariant 6 — Restored-session identity is reserved.** Pane and tab-group ids are
persisted in the workspace snapshot, so a restored tree owns ids minted by an earlier
session. New ids therefore carry a random suffix (`pane-<uuid>`, `group-<uuid>`, like
`tab:<uuid>`); a per-process counter is not a valid source for them.

**Provenance.** Measured in the performance programme: a restored `pane-1` plus a fresh
split minted `pane-1` again. Two leaves sharing one id mounted two editors over one tab,
and the split path allocated without bound until V8 hit OOM (4 GB, `RenderProcessGone
exitCode 133`) on the 25k fixture. Regression test:
`features/tabs/lib/layoutTree.test.ts` — "pane ids survive a restored workspace".
