import { DisposableStore } from "@workspace/utils";
import type { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import { commitDrop } from "./dropCommit";
import { DropOverlay } from "./dropOverlay";
import {
  captureHitTestSnapshot,
  hitTest,
  type DropTarget,
  type HitTestSnapshot,
} from "./hitTest";

export interface DragControllerOptions {
  threshold?: number;
  overlayHost?: HTMLElement;
}

export const DEFAULT_DRAG_THRESHOLD = 5;
/** Hold time before a touch becomes a tab drag (Obsidian's long press). */
export const TOUCH_LONG_PRESS_MS = 250;

/** Structural/class/style mutations under the workspace container. */
const LAYOUT_MUTATION_OPTIONS: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["class", "style"],
};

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
 *
 * Pointer moves are rAF-coalesced (latest coords win, one hit test per
 * frame) and hit testing runs over rects captured once at activation,
 * recaptured lazily after a scroll/resize or a mid-drag workspace layout
 * change invalidates them — moves run on cached rects, with no layout
 * reads or DOM queries.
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
  private snapshot: HitTestSnapshot | null = null;
  private snapshotStale = false;
  private layoutObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private observedLayoutEls = new Set<Element>();
  private frame = 0;
  private framePending = false;
  private latestMove: { x: number; y: number } | null = null;
  private touchTimer: number | null = null;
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
    const headerEl = target.closest(
      ".workspace-tab-header",
    ) as HTMLElement | null;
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
      if (
        target.closest(
          "button, .workspace-tab-header-spacer, .basalt-drag-region, .workspace-tab-overflow-menu",
        )
      ) {
        return;
      }
      const headerContainer = target.closest(
        ".workspace-tab-header-container",
      ) as HTMLElement | null;
      if (!headerContainer) return;
      for (const candidate of this.workspace.getAllLeaves()) {
        const tabs =
          candidate.parent instanceof WorkspaceTabs ? candidate.parent : null;
        if (tabs?.headerEl === headerContainer) {
          leaf = tabs.getActiveLeaf() ?? candidate;
          sourceEl = leaf.tabHeaderEl ?? headerContainer;
          break;
        }
      }
    }
    if (!leaf) return;

    const pointerId = typeof event.pointerId === "number" ? event.pointerId : 1;
    this.pending = {
      leaf,
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      sourceEl,
    };
    this.target = null;
    if (event.pointerType === "touch") this.armTouchLongPress();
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

  /** Snapshot captured at activation; recaptured after invalidation. */
  private currentSnapshot(): HitTestSnapshot {
    if (!this.snapshot || this.snapshotStale) {
      this.snapshot = captureHitTestSnapshot(this.workspace);
      this.snapshotStale = false;
      this.observeLayoutForSnapshot();
    }
    return this.snapshot;
  }

  private invalidateSnapshot(): void {
    this.snapshotStale = true;
  }

  /**
   * Watch for mid-drag workspace layout/geometry changes and mark the
   * snapshot stale (recapture stays lazy, on the next processed move).
   * `workspace.subscribe` is the public seam and fires synchronously on
   * version bumps (dock expand/collapse, mounted-set changes), but it
   * misses geometry-only mutations — toggle-stacked, sash commits,
   * dimension resets — so a MutationObserver over the workspace subtree
   * covers the structural/class/style writes that drive those changes,
   * and a ResizeObserver over the captured chrome covers geometry that
   * keeps moving after the write (the sidedock flex-basis transition).
   * Both observers are owned by the gesture store and disposed with it.
   * Elements are only ever added to the ResizeObserver (re-observing an
   * element would re-fire its initial-size callback and loop recaptures).
   */
  private observeLayoutForSnapshot(): void {
    const containerEl = this.workspace.containerEl;
    if (typeof MutationObserver === "function" && !this.layoutObserver) {
      this.layoutObserver = new MutationObserver(() => this.invalidateSnapshot());
      this.layoutObserver.observe(containerEl, LAYOUT_MUTATION_OPTIONS);
      this.gestureStore?.add(() => {
        this.layoutObserver?.disconnect();
        this.layoutObserver = null;
      });
    }
    if (typeof ResizeObserver === "function") {
      if (!this.resizeObserver) {
        this.resizeObserver = new ResizeObserver(() => this.invalidateSnapshot());
        this.gestureStore?.add(() => {
          this.resizeObserver?.disconnect();
          this.resizeObserver = null;
          this.observedLayoutEls.clear();
        });
      }
      const elements: Element[] = [
        containerEl,
        this.workspace.leftSplit.containerEl,
        this.workspace.rightSplit.containerEl,
      ];
      for (const pane of this.snapshot?.panes ?? []) {
        elements.push(pane.tabs.containerEl, pane.tabs.headerEl, pane.tabs.bodyEl);
      }
      for (const el of elements) {
        if (this.observedLayoutEls.has(el)) continue;
        this.observedLayoutEls.add(el);
        this.resizeObserver.observe(el);
      }
    }
  }

  /**
   * Touch has no hover cue, so a drag starts only after a hold: a finger
   * that moves first is scrolling, not dragging. Once the hold completes,
   * a non-passive touchmove guard keeps the page still for the rest of the
   * gesture, since `touch-action` was negotiated at gesture start.
   */
  private armTouchLongPress(): void {
    this.clearTouchTimer();
    const pending = this.pending;
    if (!pending) return;
    this.touchTimer = window.setTimeout(() => {
      this.touchTimer = null;
      if (this.pending !== pending || this.dragging || this.disposed) return;
      this.pending = null;
      this.activate(pending);
      navigator.vibrate?.(200);
      const guard = (touch: TouchEvent): void => {
        if (touch.cancelable) touch.preventDefault();
      };
      document.addEventListener("touchmove", guard, { passive: false });
      this.gestureStore?.add(() =>
        document.removeEventListener("touchmove", guard),
      );
    }, TOUCH_LONG_PRESS_MS);
  }

  private clearTouchTimer(): void {
    if (this.touchTimer === null) return;
    window.clearTimeout(this.touchTimer);
    this.touchTimer = null;
  }

  private activate(pending: PendingDrag): void {
    this.dragging = { leaf: pending.leaf, pointerId: pending.pointerId };
    this.overlay.showShield();
    this.overlay.showGhost(pending.leaf, pending.startX, pending.startY);
    document.body.classList.add("is-grabbing");
    this.snapshot = captureHitTestSnapshot(this.workspace);
    this.snapshotStale = false;
    // Scroll (capture-phase, nested scrollers included) and resize move
    // rects under the cached snapshot; mark stale and recapture lazily on
    // the next processed move instead of re-reading layout per event.
    const invalidate = () => {
      this.snapshotStale = true;
    };
    this.gestureStore?.addEventListener(window, "resize", invalidate);
    this.gestureStore?.addEventListener(window, "scroll", invalidate, {
      capture: true,
    });
    // Mid-drag layout changes (dock toggle via CmdOrCtrl+B / Ctrl+Alt+R,
    // pane split/close, plugin layout commands) move rects without a
    // resize/scroll; subscribe + observers mark the snapshot stale and
    // the next move recaptures instead of resolving detached panes.
    this.gestureStore?.add(this.workspace.subscribe(invalidate));
    this.observeLayoutForSnapshot();
    try {
      pending.sourceEl.setPointerCapture?.(pending.pointerId);
    } catch {
      // Window listeners track the pointer on their own.
    }
  }

  private scheduleMove(x: number, y: number): void {
    this.latestMove = { x, y };
    if (this.framePending) return;
    if (typeof requestAnimationFrame !== "function") {
      this.processLatestMove();
      return;
    }
    this.framePending = true;
    this.frame = requestAnimationFrame(() => {
      this.framePending = false;
      this.frame = 0;
      this.processLatestMove();
    });
  }

  private processLatestMove(): void {
    const move = this.latestMove;
    if (!move || !this.dragging || this.disposed) return;
    this.overlay.moveGhost(move.x, move.y);
    this.target = hitTest(this.workspace, move.x, move.y, {
      sourceLeaf: this.dragging.leaf,
      snapshot: this.currentSnapshot(),
    });
    // Overlay writes (split fake-target opacity on the target pane) land
    // inside the observed workspace subtree; pause the observer across
    // the synchronous write so those writes stay out of the invalidation
    // path. Records already queued from a real layout change are kept.
    const queued = this.layoutObserver?.takeRecords() ?? [];
    this.layoutObserver?.disconnect();
    try {
      this.overlay.setTarget(this.target);
    } finally {
      this.layoutObserver?.observe(
        this.workspace.containerEl,
        LAYOUT_MUTATION_OPTIONS,
      );
    }
    if (queued.length > 0) this.invalidateSnapshot();
  }

  private cancelFrame(): void {
    if (this.framePending && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.frame);
    }
    this.framePending = false;
    this.frame = 0;
    this.latestMove = null;
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.pending) {
      if (!this.pointerMatches(event)) return;
      const dx = event.clientX - this.pending.startX;
      const dy = event.clientY - this.pending.startY;
      if (Math.hypot(dx, dy) < this.threshold) return;
      if (this.touchTimer !== null) {
        // A touch that moves before the hold completes is a scroll.
        this.endGesture();
        this.pending = null;
        return;
      }
      const pending = this.pending;
      this.pending = null;
      this.activate(pending);
      event.preventDefault?.();
    }
    if (!this.dragging || !this.pointerMatches(event)) return;
    event.preventDefault?.();
    this.scheduleMove(event.clientX, event.clientY);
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
    // The up coords win over any coalesced move still waiting for a frame.
    this.cancelFrame();
    const target = hitTest(this.workspace, event.clientX, event.clientY, {
      sourceLeaf: leaf,
      snapshot: this.currentSnapshot(),
    });
    this.endGesture();
    this.overlay.clear();
    this.dragging = null;
    this.pending = null;
    this.target = null;
    if (target) commitDrop(this.workspace, leaf, target);
  }

  private endGesture(): void {
    this.cancelFrame();
    this.clearTouchTimer();
    this.snapshot = null;
    this.snapshotStale = false;
    this.gestureStore?.dispose();
    this.gestureStore = null;
    document.body.classList.remove("is-grabbing");
  }
}
