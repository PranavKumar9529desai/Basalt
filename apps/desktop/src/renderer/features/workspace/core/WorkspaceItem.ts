import type {
  SerializedSidedock,
  SerializedWorkspaceLeaf,
  SerializedWorkspaceNode,
} from "../persistence/schema";

export type SerializedWorkspaceItem =
  | SerializedWorkspaceNode
  | SerializedWorkspaceLeaf
  | SerializedSidedock;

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

/**
 * Base of the imperative workspace tree (ADR-0139 §2.1). Pure DOM: no React
 * anywhere under `features/workspace/core`.
 */
export abstract class WorkspaceItem {
  readonly id: string;
  parent: WorkspaceParentLike | null = null;
  readonly containerEl: HTMLElement;
  /** Size relative to the parent split, as a percent; null shares equally. */
  dimension: number | null = null;
  /** Set by the owning `Workspace` on each top-level split. */
  layoutChangeListener: (() => void) | null = null;
  abstract readonly kind: WorkspaceItemKind;

  protected constructor(id: string, containerEl: HTMLElement) {
    this.id = id;
    this.containerEl = containerEl;
    this.containerEl.dataset.workspaceItemId = id;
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
}
