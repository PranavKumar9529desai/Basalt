import { DisposableStore } from "@workspace/utils";
import { createWorkspaceId } from "../core/WorkspaceItem";
import type { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { WorkspaceParent } from "../core/WorkspaceItem";
import { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceSplit } from "../core/WorkspaceSplit";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import { withScrollPreservation } from "../core/WorkspaceLeaf";
import { firstTabsIn, tabsOfLeaf } from "../core/treeWalk";
import { DropOverlay } from "./dropOverlay";
import { hitTest, type DropSide, type DropTarget } from "./hitTest";
import "./dnd.css";

export interface DragControllerOptions {
  threshold?: number;
  overlayHost?: HTMLElement;
}

export const DEFAULT_DRAG_THRESHOLD = 5;

interface PendingDrag {
  leaf: WorkspaceLeaf;
  pointerId: number;
  startX: number;
  startY: number;
  sourceEl: HTMLElement;
}

interface ActiveDrag {
  leaf: WorkspaceLeaf;
  pointerId: number;
}

/**
 * One pointer path for tab drags across main, both docks and the ribbon.
 * A drag arms on tab-header pointerdown, activates after the threshold
 * distance, then commits through workspace moves on pointerup. Live DOM
 * reparenting keeps each leaf element (and its portalled React view)
 * mounted across the move.
 */
export class DragController {
  readonly overlay: DropOverlay;

  private readonly workspace: Workspace;
  private readonly threshold: number;
  private store: DisposableStore | null = null;
  private gestureStore: DisposableStore | null = null;
  private pending: PendingDrag | null = null;
  private dragging: ActiveDrag | null = null;
  private target: DropTarget | null = null;
  private bound = false;
  private disposed = false;

  constructor(workspace: Workspace, options: DragControllerOptions = {}) {
    this.workspace = workspace;
    this.threshold =
      typeof options.threshold === "number" &&
      Number.isFinite(options.threshold) &&
      options.threshold >= 0
        ? options.threshold
        : DEFAULT_DRAG_THRESHOLD;
    this.overlay = new DropOverlay({ host: options.overlayHost });
    this.attach();
  }

  get isDragging(): boolean {
    return this.dragging !== null;
  }

  get isPending(): boolean {
    return this.pending !== null;
  }

  get activeLeaf(): WorkspaceLeaf | null {
    return this.dragging?.leaf ?? this.pending?.leaf ?? null;
  }

  get currentTarget(): DropTarget | null {
    return this.target;
  }

  attach(): void {
    if (this.bound) return;
    this.disposed = false;
    const store = new DisposableStore();
    this.store = store;
    this.bound = true;
    store.addEventListener(this.workspace.containerEl, "pointerdown", (event) =>
      this.onPointerDown(event as PointerEvent),
    );
    const ribbonEl = this.workspace.leftRibbon?.containerEl;
    if (ribbonEl && ribbonEl !== this.workspace.containerEl) {
      store.addEventListener(ribbonEl, "pointerdown", (event) =>
        this.onPointerDown(event as PointerEvent),
      );
    }
  }

  cancel(): void {
    this.endGesture();
    this.overlay.clear();
    this.pending = null;
    this.dragging = null;
    this.target = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel();
    this.store?.dispose();
    this.store = null;
    this.bound = false;
    this.overlay.dispose();
  }

  private onPointerDown(event: PointerEvent): void {
    if (this.disposed || this.pending || this.dragging) return;
    if (typeof event.button === "number" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== "function") return;
    if (
      target.closest(".workspace-tab-header-close") ||
      target.closest(".workspace-tab-header-inner-close-button")
    ) {
      return;
    }
    if (target.closest(".workspace-leaf-resize-handle")) return;
    const headerEl = target.closest(".workspace-tab-header") as HTMLElement | null;
    let leaf: WorkspaceLeaf | null = null;
    let sourceEl: HTMLElement = headerEl ?? target;
    if (headerEl) {
      const holder =
        headerEl.dataset.leafId !== undefined
          ? headerEl
          : (target.closest("[data-leaf-id]") as HTMLElement | null);
      const leafId = holder?.dataset.leafId;
      if (!leafId) return;
      leaf = this.workspace.getLeafById(leafId);
    } else {
      const headerContainer = target.closest(
        ".workspace-tab-header-container",
      ) as HTMLElement | null;
      if (!headerContainer) return;
      for (const candidate of this.workspace.getAllLeaves()) {
        const tabs = tabsOfLeaf(candidate);
        if (tabs?.headerEl === headerContainer) {
          leaf = tabs.getActiveLeaf() ?? candidate;
          sourceEl = leaf.tabHeaderEl ?? headerContainer;
          break;
        }
      }
    }
    if (!leaf) return;

    const pointerId =
      typeof event.pointerId === "number" ? event.pointerId : 1;
    this.pending = {
      leaf,
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      sourceEl,
    };
    this.target = null;
    const gesture = new DisposableStore();
    this.gestureStore = gesture;
    gesture.addEventListener(window, "pointermove", (moveEvent) =>
      this.onPointerMove(moveEvent as PointerEvent),
    );
    gesture.addEventListener(window, "pointerup", (upEvent) =>
      this.onPointerUp(upEvent as PointerEvent),
    );
    gesture.addEventListener(window, "pointercancel", () => this.cancel());
    gesture.addEventListener(
      window,
      "keydown",
      (keyEvent) => {
        if ((keyEvent as KeyboardEvent).key === "Escape") {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          this.cancel();
        }
      },
      { capture: true },
    );
    gesture.addEventListener(window, "blur", () => this.cancel());
  }

  private pointerMatches(event: PointerEvent): boolean {
    const drag = this.dragging ?? this.pending;
    if (!drag) return false;
    if (typeof event.pointerId !== "number") return true;
    if (drag.pointerId === 0 || event.pointerId === 0) return true;
    return event.pointerId === drag.pointerId;
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.pending) {
      if (!this.pointerMatches(event)) return;
      const dx = event.clientX - this.pending.startX;
      const dy = event.clientY - this.pending.startY;
      if (Math.hypot(dx, dy) < this.threshold) return;
      const pending = this.pending;
      this.pending = null;
      this.dragging = { leaf: pending.leaf, pointerId: pending.pointerId };
      this.overlay.showShield();
      try {
        pending.sourceEl.setPointerCapture?.(pending.pointerId);
      } catch {
        // Window listeners track the pointer on their own.
      }
      event.preventDefault?.();
    }
    if (!this.dragging || !this.pointerMatches(event)) return;
    event.preventDefault?.();
    this.target = hitTest(this.workspace, event.clientX, event.clientY);
    this.overlay.setTarget(this.target);
  }

  private onPointerUp(event: PointerEvent): void {
    if (this.pending) {
      this.endGesture();
      this.pending = null;
      this.target = null;
      return;
    }
    if (!this.dragging || !this.pointerMatches(event)) return;
    const leaf = this.dragging.leaf;
    const target =
      hitTest(this.workspace, event.clientX, event.clientY) ?? this.target;
    this.endGesture();
    this.overlay.clear();
    this.dragging = null;
    this.pending = null;
    this.target = null;
    if (target) this.commitDrop(leaf, target);
  }

  private endGesture(): void {
    this.gestureStore?.dispose();
    this.gestureStore = null;
  }

  private adjustedIndex(
    leaf: WorkspaceLeaf,
    tabs: WorkspaceTabs,
    index: number | null,
  ): number | undefined {
    if (index === null) return undefined;
    const sourceTabs = tabsOfLeaf(leaf);
    if (sourceTabs !== tabs) return index;
    const sourceIndex = tabs.leaves.indexOf(leaf);
    return sourceIndex !== -1 && sourceIndex < index ? index - 1 : index;
  }

  private expandSide(side: DropSide): void {
    if (side === "left") this.workspace.leftSplit.expand();
    else if (side === "right") this.workspace.rightSplit.expand();
  }

  private dockForSide(side: "left" | "right"): WorkspaceSidedock {
    return side === "left" ? this.workspace.leftSplit : this.workspace.rightSplit;
  }

  private commitDock(leaf: WorkspaceLeaf, target: DropTarget): void {
    if (target.side !== "left" && target.side !== "right") return;
    const dock = this.dockForSide(target.side);
    dock.expand();
    let tabs = target.tabs ?? firstTabsIn(dock);
    if (!tabs) {
      tabs = new WorkspaceTabs({ id: createWorkspaceId("pane") });
      dock.insertChild(tabs);
    }
    const index = this.adjustedIndex(leaf, tabs, target.insertIndex);
    this.workspace.moveLeaf(leaf, tabs, index);
    dock.expand();
    this.workspace.setActiveLeaf(leaf, { focus: false });
  }

  private commitTab(leaf: WorkspaceLeaf, target: DropTarget): void {
    const tabs = target.tabs;
    if (!tabs) return;
    this.expandSide(target.side);
    const index = this.adjustedIndex(leaf, tabs, target.insertIndex);
    this.workspace.moveLeaf(leaf, tabs, index);
    this.expandSide(target.side);
    this.workspace.setActiveLeaf(leaf, { focus: false });
  }

  private commitSplit(leaf: WorkspaceLeaf, target: DropTarget): void {
    withScrollPreservation(leaf.containerEl, () => {
      const tabs = target.tabs;
      if (!tabs || target.direction === "center") return;
      if (target.side !== "main" && (target.direction === "left" || target.direction === "right")) {
        this.commitTab(leaf, { ...target, kind: "tab", direction: "center" });
        return;
      }
      const needed =
        target.direction === "top" || target.direction === "bottom"
          ? "vertical"
          : "horizontal";
      const parent = tabs.parent as unknown as WorkspaceParent | null;
      if (!parent) {
        this.commitTab(leaf, target);
        return;
      }
      const newTabs = new WorkspaceTabs({ id: createWorkspaceId("pane") });
      const before = target.direction === "top" || target.direction === "left";
      if (
        parent instanceof WorkspaceSplit &&
        parent.direction === needed &&
        (needed === "vertical" || !(parent instanceof WorkspaceSidedock))
      ) {
        if (tabs.dimension !== null) {
          const half = tabs.dimension / 2;
          tabs.dimension = half;
          newTabs.dimension = half;
        }
        const at = parent.children.indexOf(tabs);
        parent.insertChild(newTabs, before ? at : at + 1);
      } else if (parent instanceof WorkspaceParent) {
        withScrollPreservation(tabs.containerEl, () => {
          const inheritedDimension = tabs.dimension;
          tabs.dimension = null;
          const wrap = new WorkspaceSplit({
            id: createWorkspaceId("split"),
            direction: needed,
            dimension: inheritedDimension,
          });
          parent.replaceChild(tabs, wrap);
          if (before) {
            wrap.insertChild(newTabs, 0);
            wrap.insertChild(tabs, 1);
          } else {
            wrap.insertChild(tabs, 0);
            wrap.insertChild(newTabs, 1);
          }
        });
      } else {
        this.commitTab(leaf, target);
        return;
      }
      this.workspace.moveLeaf(leaf, newTabs);
      this.expandSide(target.side);
      this.workspace.setActiveLeaf(leaf, { focus: false });
    });
  }

  private commitDrop(leaf: WorkspaceLeaf, target: DropTarget): void {
    if (target.kind === "dock") this.commitDock(leaf, target);
    else if (target.kind === "split") this.commitSplit(leaf, target);
    else this.commitTab(leaf, target);
  }
}
