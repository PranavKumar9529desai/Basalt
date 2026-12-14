import { DisposableStore } from "@workspace/utils";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { createDomElement } from "./WorkspaceItem";
import { DEFAULT_SIDEDOCK_WIDTH, type SerializedSidedock } from "../persistence/schema";

export type SidedockSide = "left" | "right";

export interface WorkspaceSidedockOptions {
  id: string;
  side: SidedockSide;
  collapsed?: boolean;
  width?: number;
}

export const MIN_SIDEDOCK_WIDTH = 160;
export const MAX_SIDEDOCK_WIDTH = 720;

/**
 * A docked split column (`.workspace-split.mod-sidedock.mod-left-split` /
 * `.mod-right-split`). Vertical axis only: a narrow dock hosts no
 * horizontal child split. Collapse/expand animate width over 140ms (see
 * workspace.css), and the normalizer auto-collapses an emptied dock.
 */
export class WorkspaceSidedock extends WorkspaceSplit {
  override readonly kind = "sidedock";
  readonly side: SidedockSide;
  collapsed: boolean;
  width: number;
  /** Outer-edge resize sash, placed by the owning workspace next to the dock. */
  readonly outerSashEl: HTMLButtonElement;
  /** Optional bottom footer slot (used on left dock for VaultProfile). */
  readonly footerEl: HTMLElement | null;
  /** Set by the owning workspace: notified after expand()/collapse(). */
  onDockStateChange: (() => void) | null = null;

  private readonly sashGestureStore = new DisposableStore();

  constructor(options: WorkspaceSidedockOptions) {
    super({
      id: options.id,
      direction: "vertical",
      className: `mod-sidedock mod-${options.side}-split`,
    });
    this.side = options.side;
    this.collapsed = options.collapsed ?? true;
    this.width =
      typeof options.width === "number" &&
      Number.isFinite(options.width) &&
      options.width >= 0
        ? options.width
        : DEFAULT_SIDEDOCK_WIDTH;

    this.outerSashEl = createDomElement(
      "button",
      "workspace-leaf-resize-handle mod-sidedock-sash sat-type-label",
    );
    this.footerEl =
      this.side === "left"
        ? createDomElement("div", "workspace-sidedock-footer")
        : null;
    if (this.footerEl) this.containerEl.append(this.footerEl);
    this.outerSashEl.type = "button";
    this.outerSashEl.setAttribute("aria-label", "Resize dock");
    this.outerSashEl.dataset.resizeAxis = "horizontal";
    this.sashGestureStore.addEventListener(
      this.outerSashEl,
      "pointerdown",
      (event) => this.beginOuterDrag(event as PointerEvent),
    );
    this.sashGestureStore.addEventListener(this.outerSashEl, "dblclick", () => {
      this.width = DEFAULT_SIDEDOCK_WIDTH;
      this.applyWidth();
      this.notifyLayoutChanged();
      this.onDockStateChange?.();
    });
    this.applyWidth();
  }

  expand(): void {
    if (!this.collapsed) return;
    this.collapsed = false;
    this.applyWidth();
    this.notifyLayoutChanged();
    this.onDockStateChange?.();
  }

  collapse(): void {
    if (this.collapsed) return;
    this.collapsed = true;
    this.applyWidth();
    this.notifyLayoutChanged();
    this.onDockStateChange?.();
  }

  toggle(): boolean {
    if (this.collapsed) this.expand();
    else this.collapse();
    return !this.collapsed;
  }

  /** Empty docks collapse themselves (called by the normalizer). */
  collapseIfEmpty(leafCount: number): void {
    if (leafCount === 0) this.collapse();
  }

  setWidth(width: number): void {
    if (!Number.isFinite(width)) return;
    this.width = Math.min(
      Math.max(width, MIN_SIDEDOCK_WIDTH),
      MAX_SIDEDOCK_WIDTH,
    );
    this.applyWidth();
    this.onDockStateChange?.();
  }

  override syncChildrenDom(): void {
    super.syncChildrenDom();
    if (this.footerEl) {
      this.containerEl.append(this.footerEl);
    }
  }

  override serialize(): SerializedSidedock {
    return {
      id: this.id,
      type: "split",
      direction: "vertical",
      collapsed: this.collapsed,
      width: this.width,
      children: this.children.map((child) =>
        child.serialize(),
      ) as SerializedSidedock["children"],
    };
  }

  dispose(): void {
    this.onDockStateChange = null;
    super.dispose();
    this.sashGestureStore.dispose();
  }

  private applyWidth(): void {
    const basis = this.collapsed ? "0px" : `${this.width}px`;
    this.containerEl.style.flexGrow = "0";
    this.containerEl.style.flexShrink = "0";
    this.containerEl.style.flexBasis = basis;
    this.containerEl.classList.toggle("mod-collapsed", this.collapsed);
    this.outerSashEl.classList.toggle("mod-collapsed", this.collapsed);
    this.outerSashEl.setAttribute(
      "aria-expanded",
      String(!this.collapsed),
    );
  }

  private beginOuterDrag(event: PointerEvent): void {
    if (this.collapsed) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = this.width;
    const gesture = new DisposableStore();
    // Register on the dock's own store so disposing it mid-drag tears
    // down the window pointer listeners instead of leaking them.
    const unregisterGesture = this.sashGestureStore.add(gesture);
    gesture.add(unregisterGesture);
    let latest = startWidth;
    let frame = 0;
    let framePending = false;
    const applyFrame = () => {
      framePending = false;
      this.containerEl.style.flexBasis = `${latest}px`;
    };
    gesture.addEventListener(window, "pointermove", (moveEvent) => {
      const pointer = moveEvent as PointerEvent;
      const delta =
        this.side === "left"
          ? pointer.clientX - startX
          : startX - pointer.clientX;
      latest = Math.min(
        Math.max(startWidth + delta, MIN_SIDEDOCK_WIDTH),
        MAX_SIDEDOCK_WIDTH,
      );
      if (typeof requestAnimationFrame === "function") {
        if (!framePending) {
          framePending = true;
          frame = requestAnimationFrame(applyFrame);
        }
      } else {
        applyFrame();
      }
    });
    const finish = (commit: boolean) => {
      gesture.dispose();
      if (commit) {
        this.width = latest;
        this.applyWidth();
        this.notifyLayoutChanged();
        this.onDockStateChange?.();
      } else {
        this.applyWidth();
      }
    };
    gesture.add(() => {
      if (framePending && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame);
      }
    });
    gesture.addEventListener(window, "pointerup", () => finish(true), {
      once: true,
    });
    gesture.addEventListener(window, "pointercancel", () => finish(false), {
      once: true,
    });
  }
}
