import { DisposableStore } from "@workspace/utils";
import type {
  SerializedSidedock,
  SerializedWorkspaceLeaf,
  SerializedWorkspaceNode,
} from "../persistence/schema";

export type SerializedWorkspaceItem =
  | SerializedWorkspaceNode
  | SerializedWorkspaceLeaf
  | SerializedSidedock;

export type ResizeAxis = "horizontal" | "vertical";

/**
 * Structural parent contract. Kept in this file so `WorkspaceLeaf` carries
 * no runtime import of its parent classes (no module cycle).
 */
export interface WorkspaceParentLike {
  readonly id: string;
  readonly containerEl: HTMLElement;
  parent: WorkspaceParentLike | null;
  readonly children: readonly WorkspaceItem[];
  insertChild(child: WorkspaceItem, index?: number): void;
  removeChild(child: WorkspaceItem): void;
  replaceChild(oldChild: WorkspaceItem, newChild: WorkspaceItem): void;
  pruneDegenerate?(): void;
  beginChildResize?(child: WorkspaceItem, event: PointerEvent): void;
  resetChildResize?(child: WorkspaceItem): void;
}

export type WorkspaceItemKind = "split" | "root" | "sidedock" | "tabs" | "leaf";

let idCounter = 0;

export function createWorkspaceId(prefix = "ws"): string {
  idCounter += 1;
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 0xffffff)
          .toString(36)
          .padStart(6, "0");
  return `${prefix}-${idCounter}-${random}`;
}

export function createDomElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function cloneStateRecord(
  state: Record<string, unknown>,
): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  } catch {
    return { ...state };
  }
}

let pruneSuppressionDepth = 0;

/**
 * Keep a structural swap (unwrap, reparent, hydration) from pruning nodes
 * halfway through the mutation. Callers prune the source explicitly once the
 * new attachment exists, so pruning still lands in the same synchronous turn.
 */
export function withSuppressedPruning<T>(fn: () => T): T {
  pruneSuppressionDepth += 1;
  try {
    return fn();
  } finally {
    pruneSuppressionDepth -= 1;
  }
}

/**
 * Reconcile a container to `desired` without touching `preserve` nodes the
 * item owns (its resize handle, a dock's vault profile row). Owned nodes keep
 * their identity and their place in the order.
 */
export function reconcileDomChildren(
  container: HTMLElement,
  desired: readonly HTMLElement[],
  preserve: readonly HTMLElement[] = [],
): void {
  const wanted = new Set<HTMLElement>(desired);
  const kept = new Set<HTMLElement>(preserve);
  for (const child of Array.from(container.childNodes)) {
    if (
      !(child instanceof HTMLElement) ||
      (!wanted.has(child) && !kept.has(child))
    ) {
      child.remove();
    }
  }
  let cursor: ChildNode | null = container.firstChild;
  for (const el of desired) {
    while (cursor && cursor !== el && kept.has(cursor as HTMLElement)) {
      cursor = cursor.nextSibling;
    }
    if (cursor === el) {
      cursor = el.nextSibling;
      continue;
    }
    container.insertBefore(el, cursor);
    cursor = el.nextSibling;
  }
}

const MIN_RESIZE_SHARE = 5;

/**
 * Base of the imperative workspace tree (ADR-0139 §2.1). Pure DOM: no React
 * anywhere under `features/workspace/core`. Every item owns one `<hr>` resize
 * handle for its whole lifetime; a parent split reads it as the drag target
 * for that item's trailing boundary.
 */
export abstract class WorkspaceItem {
  readonly id: string;
  parent: WorkspaceParentLike | null = null;
  readonly containerEl: HTMLElement;
  /** Owned trailing-boundary sash; stable for the item lifetime. */
  readonly resizeHandleEl: HTMLHRElement;
  /** Size relative to the parent split, as a percent; null shares equally. */
  dimension: number | null = null;
  /** Set by the owning `Workspace` on each top-level split. */
  layoutChangeListener: (() => void) | null = null;
  abstract readonly kind: WorkspaceItemKind;

  protected constructor(id: string, containerEl: HTMLElement) {
    this.id = id;
    this.containerEl = containerEl;
    this.containerEl.dataset.workspaceItemId = id;
    this.resizeHandleEl = createDomElement(
      "hr",
      "workspace-leaf-resize-handle tappable",
    );
    this.containerEl.append(this.resizeHandleEl);
    this.resizeHandleEl.addEventListener("pointerdown", (event) => {
      this.onResizeHandlePointerDown(event as PointerEvent);
    });
    this.resizeHandleEl.addEventListener("dblclick", () => {
      this.onResizeHandleDoubleClick();
    });
  }

  getRoot(): WorkspaceItem {
    if (!this.parent) return this;
    return (this.parent as unknown as WorkspaceItem).getRoot();
  }

  getContainer(): HTMLElement {
    return this.containerEl;
  }

  /** Recompute child geometry after a resize; splits override this. */
  recomputeChildrenDimensions(): void {}

  /** Hook fired when this item's box changes size (drag commit, layout). */
  onResize(): void {}

  abstract serialize(): SerializedWorkspaceItem;

  detach(): void {
    this.parent?.removeChild(this);
  }

  dispose(): void {}

  isAncestorOf(candidate: WorkspaceItem): boolean {
    let current: WorkspaceParentLike | null = candidate.parent;
    while (current) {
      if (current === (this as unknown as WorkspaceParentLike)) return true;
      current = current.parent;
    }
    return false;
  }

  /** Notify the owning workspace (installed on the tree root) of a change. */
  protected notifyLayoutChanged(): void {
    this.getRoot().layoutChangeListener?.();
  }

  /** A child item's handle resizes it against its next sibling. */
  protected onResizeHandlePointerDown(event: PointerEvent): void {
    const parent = this.parent;
    if (parent instanceof WorkspaceParent) parent.beginChildResize(this, event);
  }

  /** Double-clicking a child handle returns both neighbours to equal shares. */
  protected onResizeHandleDoubleClick(): void {
    const parent = this.parent;
    if (parent instanceof WorkspaceParent) parent.resetChildResize(this);
  }
}

/**
 * A workspace item that owns ordered children (split, sidedock, tabs).
 * Child containers are kept in `containerEl` in child order around the item's
 * own handle. Empty panes/splits prune themselves synchronously on removal;
 * a single-child split unwraps into its parent unless it is a root, dock or
 * tab pane.
 */
export abstract class WorkspaceParent
  extends WorkspaceItem
  implements WorkspaceParentLike
{
  readonly kind: WorkspaceItemKind = "split";
  children: WorkspaceItem[] = [];
  /** Root, docks and tab panes legitimately hold a single child. */
  protected readonly allowSingleChild: boolean = false;
  protected readonly resizeGestureStore = new DisposableStore();
  private prunedFromTree = false;

  protected constructor(id: string, containerEl: HTMLElement) {
    super(id, containerEl);
  }

  insertChild(child: WorkspaceItem, index?: number): void {
    if (child === (this as unknown as WorkspaceItem)) return;
    const previous = child.parent;
    if (previous === this) {
      this.moveChild(child, index);
      return;
    }
    if (previous) withSuppressedPruning(() => previous.removeChild(child));
    child.parent = this;
    const at =
      index === undefined || index >= this.children.length
        ? this.children.length
        : Math.max(0, index);
    this.children.splice(at, 0, child);
    this.syncChildrenDom();
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
    previous?.pruneDegenerate?.();
  }

  /** Reorder an existing child without an intermediate detach/prune. */
  moveChild(child: WorkspaceItem, index?: number): void {
    const from = this.children.indexOf(child);
    if (from === -1) return;
    this.children.splice(from, 1);
    const at =
      index === undefined || index >= this.children.length
        ? this.children.length
        : Math.max(0, index);
    this.children.splice(at, 0, child);
    this.syncChildrenDom();
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
  }

  removeChild(child: WorkspaceItem): void {
    const index = this.children.indexOf(child);
    if (index === -1) return;
    this.children.splice(index, 1);
    child.parent = null;
    this.syncChildrenDom();
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
    this.pruneIfDegenerate();
  }

  replaceChild(oldChild: WorkspaceItem, newChild: WorkspaceItem): void {
    if (oldChild === newChild) return;
    const previous = newChild.parent;
    if (previous === this) {
      const existing = this.children.indexOf(newChild);
      if (existing !== -1) this.children.splice(existing, 1);
    } else if (previous) {
      withSuppressedPruning(() => previous.removeChild(newChild));
    }
    const index = this.children.indexOf(oldChild);
    if (index === -1) return;
    oldChild.parent = null;
    newChild.parent = this;
    this.children[index] = newChild;
    this.syncChildrenDom();
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
    previous?.pruneDegenerate?.();
  }

  forEach(callback: (child: WorkspaceItem) => void): void {
    for (const child of this.children.slice()) callback(child);
  }

  getChild(index: number): WorkspaceItem | undefined {
    return this.children[index];
  }

  get childCount(): number {
    return this.children.length;
  }

  /** Resize `child` against its next sibling along this parent's axis. */
  beginChildResize(child: WorkspaceItem, event: PointerEvent): void {
    const axis = this.resizeAxis;
    const index = this.children.indexOf(child);
    if (!axis || index === -1) return;
    const next = this.children[index + 1];
    if (!next) return;
    const horizontal = axis === "horizontal";
    const total = horizontal
      ? this.containerEl.clientWidth
      : this.containerEl.clientHeight;
    if (total <= 0) return;
    event.preventDefault();
    try {
      child.resizeHandleEl.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture is an optimization; window listeners below still track.
    }
    const startPos = horizontal ? event.clientX : event.clientY;
    const shares = this.childShares();
    const baseFirst = shares[index] ?? 0;
    const pairSum = baseFirst + (shares[index + 1] ?? 0);
    let latestFirst = baseFirst;
    let frame = 0;
    let framePending = false;

    const gesture = new DisposableStore();
    // Register on this parent's store so disposing it mid-drag tears down
    // the window pointer listeners instead of leaking them.
    const unregisterGesture = this.resizeGestureStore.add(gesture);
    gesture.add(unregisterGesture);
    const applyFrame = () => {
      framePending = false;
      child.containerEl.style.flexGrow = String(latestFirst);
      next.containerEl.style.flexGrow = String(pairSum - latestFirst);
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
        Math.max(baseFirst + deltaPct, MIN_RESIZE_SHARE),
        Math.max(pairSum - MIN_RESIZE_SHARE, MIN_RESIZE_SHARE),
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
        child.dimension = latestFirst;
        next.dimension = pairSum - latestFirst;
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

  /** Reset a child and its next sibling to equal shares (double-click). */
  resetChildResize(child: WorkspaceItem): void {
    const index = this.children.indexOf(child);
    if (index === -1) return;
    const next = this.children[index + 1];
    if (!next) return;
    const othersExplicit = this.children.some(
      (c, i) => i !== index && i !== index + 1 && c.dimension !== null,
    );
    if (othersExplicit) {
      const shares = this.childShares();
      const half = ((shares[index] ?? 0) + (shares[index + 1] ?? 0)) / 2;
      child.dimension = half > 0 ? half : null;
      next.dimension = half > 0 ? half : null;
    } else {
      child.dimension = null;
      next.dimension = null;
    }
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
  }

  /**
   * Bottom-up self-healing pass used after hydration. Runtime add/remove
   * paths call the same pruning inline from `removeChild`.
   */
  pruneDegenerate(): void {
    for (const child of this.children.slice()) {
      if (child instanceof WorkspaceParent) child.pruneDegenerate();
    }
    this.pruneIfDegenerate();
  }

  /** Empty-pane/dock policy; root keeps its own box and overrides this. */
  protected onEmptied(): void {
    const parent = this.parent;
    if (!parent) return;
    this.prunedFromTree = true;
    parent.removeChild(this);
    this.dispose();
  }

  /** DOM order of owned chrome plus child containers. */
  protected domOrder(): HTMLElement[] {
    return [
      this.resizeHandleEl,
      ...this.children.map((child) => child.containerEl),
    ];
  }

  /** Owned elements the reconciler leaves in place. */
  protected preservedDomElements(): HTMLElement[] {
    return [this.resizeHandleEl];
  }

  protected syncChildrenDom(): void {
    reconcileDomChildren(
      this.containerEl,
      this.domOrder(),
      this.preservedDomElements(),
    );
  }

  override recomputeChildrenDimensions(): void {
    for (const child of this.children) child.onResize();
  }

  override dispose(): void {
    this.resizeGestureStore.dispose();
  }

  /** Main-axis direction for child resizing; null when children have no axis. */
  protected get resizeAxis(): ResizeAxis | null {
    return null;
  }

  protected childShares(): number[] {
    const valid = this.children.map((child) => {
      const v = child.dimension;
      return v !== null && Number.isFinite(v) && v > 0 ? v : null;
    });
    const explicitSum = valid.reduce<number>((sum, v) => sum + (v ?? 0), 0);
    const nullCount = valid.filter((v) => v === null).length;
    if (nullCount === 0) {
      return explicitSum > 0
        ? valid.map((v) => ((v ?? 0) / explicitSum) * 100)
        : valid.map(() => (valid.length > 0 ? 100 / valid.length : 0));
    }
    if (explicitSum >= 100 && valid.length > 0) {
      const explicitCount = valid.length - nullCount;
      const targetExplicit = 100 * (explicitCount / valid.length);
      const equalShare = (100 - targetExplicit) / nullCount;
      return valid.map((v) =>
        v !== null ? (v / explicitSum) * targetExplicit : equalShare,
      );
    }
    const equalShare = Math.max(0, 100 - explicitSum) / nullCount;
    return valid.map((v) => (v !== null ? v : equalShare));
  }

  private pruneIfDegenerate(): void {
    if (this.prunedFromTree || pruneSuppressionDepth > 0) return;
    if (this.children.length === 0) {
      this.onEmptied();
      return;
    }
    if (!this.allowSingleChild && this.children.length === 1 && this.parent) {
      const sole = this.children[0]!;
      this.prunedFromTree = true;
      sole.dimension = this.dimension;
      this.children.length = 0;
      sole.parent = null;
      const parent = this.parent;
      parent.replaceChild(this, sole);
      this.dispose();
    }
  }
}
