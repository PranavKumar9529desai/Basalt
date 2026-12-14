import { DisposableStore } from "@workspace/utils";
import { WorkspaceParent, reconcileDomChildren } from "./WorkspaceParent";
import { createDomElement } from "./WorkspaceItem";
import type {
  SerializedWorkspaceNode,
  SerializedWorkspaceSplit,
} from "../persistence/schema";

export type SplitDirection = "horizontal" | "vertical";

export interface WorkspaceSplitOptions {
  id: string;
  direction?: SplitDirection;
  dimension?: number | null;
  className?: string;
}

const MIN_CHILD_PERCENT = 5;

/**
 * A split container: children share its main axis in proportion to their
 * `dimension` percentages (null shares the remainder equally). Between
 * adjacent children sits a 4px resize sash; dragging it writes DOM flex
 * directly per frame and commits once on pointer-up, and double-clicking
 * resets both neighbours to equal flex (`dimension = null`).
 */
export class WorkspaceSplit extends WorkspaceParent {
  direction: SplitDirection;
  private readonly sashStore = new DisposableStore();
  private sashEls: HTMLButtonElement[] = [];

  constructor(options: WorkspaceSplitOptions) {
    const containerEl = createDomElement(
      "div",
      `workspace-split ${options.className ?? ""}`.trim(),
    );
    super(options.id, containerEl);
    this.direction = options.direction ?? "horizontal";
    this.dimension = options.dimension ?? null;
    containerEl.classList.add(`mod-${this.direction}`);
  }

  setDirection(direction: SplitDirection): void {
    if (this.direction === direction) return;
    this.containerEl.classList.remove(`mod-${this.direction}`);
    this.direction = direction;
    this.containerEl.classList.add(`mod-${direction}`);
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
  }

  getSashElements(): HTMLButtonElement[] {
    return [...this.sashEls];
  }

  override syncChildrenDom(): void {
    this.sashStore.clear();
    this.sashEls = [];
    const nodes: HTMLElement[] = [];
    this.children.forEach((child, index) => {
      if (index > 0) nodes.push(this.createSash(index - 1));
      nodes.push(child.containerEl);
    });
    reconcileDomChildren(this.containerEl, nodes);
  }

  override recomputeChildrenDimensions(): void {
    if (this.children.length === 1) {
      const sole = this.children[0]!;
      sole.containerEl.style.flexGrow = "1";
      sole.containerEl.style.flexShrink = "1";
      sole.containerEl.style.flexBasis = "100%";
      sole.onResize();
      return;
    }
    const shares = this.childShares();
    this.children.forEach((child, index) => {
      const share = shares[index] ?? 0;
      child.containerEl.style.flexGrow = "0";
      child.containerEl.style.flexShrink = "1";
      child.containerEl.style.flexBasis = `${share}%`;
      child.onResize();
    });
  }

  /** Reset a sash's two neighbours to equal flex (double-click target). */
  resetSashSiblings(sashIndex: number): void {
    const first = this.children[sashIndex];
    const second = this.children[sashIndex + 1];
    if (!first || !second) return;
    first.dimension = null;
    second.dimension = null;
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
  }

  override serialize(): SerializedWorkspaceNode {
    const node: SerializedWorkspaceSplit = {
      id: this.id,
      type: "split",
      direction: this.direction,
      children: this.children.map((child) => child.serialize()) as SerializedWorkspaceSplit["children"],
    };
    if (this.dimension !== null) node.dimension = this.dimension;
    return node;
  }

  dispose(): void {
    this.sashStore.dispose();
  }

  private childShares(): number[] {
    const explicit = this.children.map((child) => child.dimension);
    const explicitSum = explicit.reduce<number>(
      (sum, value) => sum + (value !== null && Number.isFinite(value) && value > 0 ? value : 0),
      0,
    );
    const nullCount = explicit.filter((value) => value === null).length;
    const remainder = Math.max(0, 100 - explicitSum);
    const equalShare = nullCount > 0 ? remainder / nullCount : 0;
    return explicit.map((value) =>
      value !== null && Number.isFinite(value) && value > 0 ? value : equalShare,
    );
  }

  private createSash(sashIndex: number): HTMLButtonElement {
    const sash = createDomElement(
      "button",
      "workspace-leaf-resize-handle sat-type-label",
    );
    sash.type = "button";
    sash.setAttribute("aria-label", "Resize panes");
    sash.dataset.sashIndex = String(sashIndex);
    sash.dataset.resizeAxis = this.direction;
    this.sashStore.addEventListener(sash, "pointerdown", (event) => {
      this.beginSashDrag(event as PointerEvent, sashIndex, sash);
    });
    this.sashStore.addEventListener(sash, "dblclick", () => {
      this.resetSashSiblings(sashIndex);
    });
    this.sashEls.push(sash);
    return sash;
  }

  private beginSashDrag(
    event: PointerEvent,
    sashIndex: number,
    sash: HTMLButtonElement,
  ): void {
    const first = this.children[sashIndex];
    const second = this.children[sashIndex + 1];
    if (!first || !second) return;
    const horizontal = this.direction === "horizontal";
    const total = horizontal
      ? this.containerEl.clientWidth
      : this.containerEl.clientHeight;
    if (total <= 0) return;
    event.preventDefault();
    try {
      sash.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture is an optimization; window listeners below still track.
    }
    const startPos = horizontal ? event.clientX : event.clientY;
    const shares = this.childShares();
    const baseFirst = shares[sashIndex] ?? 0;
    const pairSum = (shares[sashIndex] ?? 0) + (shares[sashIndex + 1] ?? 0);
    let latestFirst = baseFirst;
    let frame = 0;
    let framePending = false;

    const gesture = new DisposableStore();
    // Register on the split's own store so disposing the split mid-drag
    // tears down the window pointer listeners instead of leaking them.
    const unregisterGesture = this.sashStore.add(gesture);
    gesture.add(unregisterGesture);
    const applyFrame = () => {
      framePending = false;
      first.containerEl.style.flexBasis = `${latestFirst}%`;
      second.containerEl.style.flexBasis = `${pairSum - latestFirst}%`;
    };
    gesture.add(() => {
      if (framePending && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame);
      }
    });
    gesture.addEventListener(window, "pointermove", (moveEvent) => {
      const pointer = moveEvent as PointerEvent;
      const pos = horizontal ? pointer.clientX : pointer.clientY;
      const deltaPct = ((pos - startPos) / total) * 100;
      latestFirst = Math.min(
        Math.max(baseFirst + deltaPct, MIN_CHILD_PERCENT),
        Math.max(pairSum - MIN_CHILD_PERCENT, MIN_CHILD_PERCENT),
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
        first.dimension = latestFirst;
        second.dimension = pairSum - latestFirst;
      }
      this.recomputeChildrenDimensions();
      if (commit) this.notifyLayoutChanged();
    };
    gesture.addEventListener(window, "pointerup", () => finish(true), {
      once: true,
    });
    gesture.addEventListener(window, "pointercancel", () => finish(false), {
      once: true,
    });
  }
}
