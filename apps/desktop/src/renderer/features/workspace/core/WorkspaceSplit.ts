import {
  WorkspaceParent,
  createDomElement,
  type ResizeAxis,
} from "./WorkspaceItem";
import { childSharesOf } from "./splitGeometry";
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

/**
 * A split container: children share its main axis in proportion to their
 * `dimension` percentages (null shares the remainder equally). Each child
 * owns its own trailing `<hr>` sash, so inserting siblings keeps the handle
 * in place; dragging a child's handle writes `flexGrow` per frame and commits
 * once on pointer-up, and double-clicking it resets both neighbours to equal
 * flex (`dimension = null`). A drag cascades through every sibling on
 * both sides of the handle, nearest first, with a 200px floor per pane.
 */
export class WorkspaceSplit extends WorkspaceParent {
  direction: SplitDirection;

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
    this.notifyLayoutChanged("split");
  }

  override recomputeChildrenDimensions(): void {
    const allNull = this.children.every(
      (child) =>
        child.dimension === null ||
        !Number.isFinite(child.dimension) ||
        child.dimension <= 0,
    );
    if (allNull) {
      for (const child of this.children) {
        child.containerEl.style.flexGrow = "";
        child.onResize();
      }
      return;
    }
    const shares = childSharesOf(this.children);
    this.children.forEach((child, index) => {
      const share = shares[index] ?? 0;
      child.containerEl.style.flexGrow = share > 0 ? String(share) : "";
      child.onResize();
    });
  }

  override serialize(): SerializedWorkspaceNode {
    const node: SerializedWorkspaceSplit = {
      id: this.id,
      type: "split",
      direction: this.direction,
      children: this.children.map((child) =>
        child.serialize(),
      ) as SerializedWorkspaceSplit["children"],
    };
    if (this.dimension !== null) node.dimension = this.dimension;
    return node;
  }

  protected override get resizeAxis(): ResizeAxis | null {
    return this.direction;
  }
}

/**
 * The main-area split (`.workspace-split.mod-root`). A root with a single
 * pane serializes as that pane, matching the v4 envelope where `main` may
 * be a tabs node directly. Roots stay in place when emptied.
 */
export class WorkspaceRoot extends WorkspaceSplit {
  override readonly kind = "root";
  protected override readonly allowSingleChild = true;

  constructor(
    id: string,
    direction: SplitDirection = "horizontal",
    dimension: number | null = null,
  ) {
    super({ id, direction, dimension, className: "mod-root" });
  }

  override serialize(): SerializedWorkspaceNode {
    if (this.children.length === 1) {
      return this.children[0]!.serialize() as SerializedWorkspaceNode;
    }
    return super.serialize();
  }

  protected override onEmptied(): void {
    // The root box stays; hydrate/ensureRootTabs seeds a fresh pane.
  }
}
