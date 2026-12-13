import { WorkspaceSplit, type SplitDirection } from "./WorkspaceSplit";
import type { SerializedWorkspaceNode } from "../persistence/schema";

/**
 * The main-area split (`.workspace-split.mod-root`). A root with a single
 * pane serializes as that pane, matching the v4 envelope where `main` may
 * be a tabs node directly; the normalizer guarantees at least one pane.
 */
export class WorkspaceRoot extends WorkspaceSplit {
  override readonly kind = "root";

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
}
