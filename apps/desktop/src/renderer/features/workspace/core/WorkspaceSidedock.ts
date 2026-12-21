import { DisposableStore } from "@workspace/utils";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { createDomElement } from "./WorkspaceItem";
import {
  DEFAULT_SIDEDOCK_WIDTH,
  type SerializedSidedock,
} from "../persistence/schema";

export type SidedockSide = "left" | "right";

export interface WorkspaceSidedockOptions {
  id: string;
  side: SidedockSide;
  collapsed?: boolean;
  width?: number;
}

export const MIN_SIDEDOCK_WIDTH = 160;
export const MAX_SIDEDOCK_WIDTH = 720;
/** Dragging the inner sash below this width collapses the dock. */
const COLLAPSE_DRAG_THRESHOLD = 50;

/**
 * A docked split column (`.workspace-split.mod-sidedock.mod-left-split` /
 * `.mod-right-split`). Vertical axis only: a narrow dock hosts no horizontal
 * child split. Its inherited `<hr>` sits on the inner edge; dragging it below
 * 50 px collapses the dock and double-clicking resets the default width.
 */
export class WorkspaceSidedock extends WorkspaceSplit {
  override readonly kind = "sidedock";
  protected override readonly allowSingleChild = true;
  readonly side: SidedockSide;
  collapsed: boolean;
  width: number;
  /** Bottom vault-profile slot on the primary/left dock; null on the right. */
  readonly vaultProfileEl: HTMLDivElement | null;
  /** Set by the owning workspace: notified after expand()/collapse(). */
  onDockStateChange: (() => void) | null = null;

  private readonly sashGestureStore = new DisposableStore();

  constructor(options: WorkspaceSidedockOptions) {
    const physical =
      options.side === "left" ? "mod-primary-split" : "mod-secondary-split";
    super({
      id: options.id,
      direction: "vertical",
      className: `mod-sidedock mod-${options.side}-split ${physical}`,
    });
    this.side = options.side;
    this.collapsed = options.collapsed ?? true;
    this.width =
      typeof options.width === "number" &&
      Number.isFinite(options.width) &&
      options.width >= 0
        ? options.width
        : DEFAULT_SIDEDOCK_WIDTH;
    this.vaultProfileEl =
      this.side === "left"
        ? createDomElement("div", "workspace-sidedock-vault-profile")
        : null;
    this.resizeHandleEl.setAttribute("aria-label", "Resize dock");
    this.resizeHandleEl.dataset.resizeAxis = "horizontal";
    if (this.vaultProfileEl) this.containerEl.append(this.vaultProfileEl);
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

  setWidth(width: number): void {
    if (!Number.isFinite(width)) return;
    this.width = Math.min(
      Math.max(width, MIN_SIDEDOCK_WIDTH),
      MAX_SIDEDOCK_WIDTH,
    );
    this.applyWidth();
    this.onDockStateChange?.();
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

  override dispose(): void {
    this.onDockStateChange = null;
    this.containerEl.classList.remove("mod-resizing");
    super.dispose();
    this.sashGestureStore.dispose();
  }

  protected override onEmptied(): void {
    this.collapse();
  }

  protected override domOrder(): HTMLElement[] {
    return [
      ...super.domOrder(),
      ...(this.vaultProfileEl ? [this.vaultProfileEl] : []),
    ];
  }

  protected override preservedDomElements(): HTMLElement[] {
    return [
      ...super.preservedDomElements(),
      ...(this.vaultProfileEl ? [this.vaultProfileEl] : []),
    ];
  }

  protected override onResizeHandlePointerDown(event: PointerEvent): void {
    this.beginOuterDrag(event);
  }

  protected override onResizeHandleDoubleClick(): void {
    this.width = DEFAULT_SIDEDOCK_WIDTH;
    this.applyWidth();
    this.notifyLayoutChanged();
    this.onDockStateChange?.();
  }

  private applyWidth(): void {
    const basis = this.collapsed ? "0px" : `${this.width}px`;
    this.containerEl.style.flexGrow = "0";
    this.containerEl.style.flexShrink = "0";
    this.containerEl.style.flexBasis = basis;
    this.containerEl.style.setProperty("--dock-width", `${this.width}px`);
    this.containerEl.classList.toggle("mod-collapsed", this.collapsed);
    this.containerEl.classList.toggle(
      "is-sidedock-collapsed",
      this.collapsed,
    );
    this.resizeHandleEl.setAttribute(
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
    this.containerEl.classList.add("mod-resizing");
    let latest = startWidth;
    let frame = 0;
    let framePending = false;
    const applyFrame = () => {
      framePending = false;
      this.containerEl.style.flexBasis = `${latest}px`;
      this.containerEl.style.setProperty(
        "--dock-width",
        `${Math.max(latest, MIN_SIDEDOCK_WIDTH)}px`,
      );
    };
    gesture.addEventListener(window, "pointermove", (moveEvent) => {
      const pointer = moveEvent as PointerEvent;
      const delta =
        this.side === "left"
          ? pointer.clientX - startX
          : startX - pointer.clientX;
      latest = Math.min(Math.max(startWidth + delta, 0), MAX_SIDEDOCK_WIDTH);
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
      this.containerEl.classList.remove("mod-resizing");
      if (commit && latest < COLLAPSE_DRAG_THRESHOLD) {
        this.collapse();
        return;
      }
      if (commit) {
        this.setWidth(latest);
        this.notifyLayoutChanged();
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
