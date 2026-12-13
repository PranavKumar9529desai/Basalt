import {
  WorkspaceItem,
  type WorkspaceItemKind,
  type WorkspaceParentLike,
} from "./WorkspaceItem";

export function reconcileDomChildren(
  container: HTMLElement,
  desired: readonly HTMLElement[],
): void {
  const wanted = new Set<HTMLElement>(desired);
  for (const child of Array.from(container.childNodes)) {
    if (!(child instanceof HTMLElement) || !wanted.has(child)) child.remove();
  }
  let cursor: ChildNode | null = container.firstChild;
  for (const el of desired) {
    if (cursor === el) {
      cursor = el.nextSibling;
      continue;
    }
    container.insertBefore(el, cursor);
  }
}

/**
 * A workspace item that owns ordered children (split, sidedock, tabs).
 * Child containers are kept in `containerEl` in child order; subclasses
 * override `syncChildrenDom` to interleave sashes or a tab header.
 */
export abstract class WorkspaceParent
  extends WorkspaceItem
  implements WorkspaceParentLike
{
  readonly kind: WorkspaceItemKind = "split";
  children: WorkspaceItem[] = [];

  constructor(id: string, containerEl: HTMLElement) {
    super(id, containerEl);
  }

  insertChild(child: WorkspaceItem, index?: number): void {
    if (child === (this as unknown as WorkspaceItem)) return;
    if (child.parent) child.parent.removeChild(child);
    child.parent = this;
    if (index === undefined || index >= this.children.length) {
      this.children.push(child);
    } else {
      this.children.splice(Math.max(0, index), 0, child);
    }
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
  }

  replaceChild(oldChild: WorkspaceItem, newChild: WorkspaceItem): void {
    const index = this.children.indexOf(oldChild);
    if (index === -1) return;
    if (newChild.parent && newChild.parent !== (this as unknown as WorkspaceParentLike)) {
      newChild.parent.removeChild(newChild);
    }
    oldChild.parent = null;
    newChild.parent = this;
    this.children[index] = newChild;
    this.syncChildrenDom();
    this.recomputeChildrenDimensions();
    this.notifyLayoutChanged();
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

  protected syncChildrenDom(): void {
    reconcileDomChildren(
      this.containerEl,
      this.children.map((child) => child.containerEl),
    );
  }

  override recomputeChildrenDimensions(): void {
    for (const child of this.children) child.onResize();
  }
}
