/**
 * ```tasks widget island host (island architecture).
 *
 * The editor widget (packages/editor) renders the DOM shell + rows (fast) and
 * hands this host the container + render context AFTER the decoration walk.
 * This host mounts the React/shadcn controls — toolbar, row-action menu,
 * explain panel — into the anchors the DOM renderer emits. React never runs
 * on the typing path: mounting is deferred past the walk (ADR-019 gate) and
 * every root is torn down on remount / destroy.
 *
 * Phase 1: the seam + lifecycle. The DOM renderer emits no island anchors
 * yet, so this host mounts nothing and returns a no-op cleanup; Phase 3 wires
 * the toolbar / row-actions / explain mounts here.
 */
import type { MountTaskQueryIslandsFn, TaskQueryIslandCtx } from "@workspace/editor";

export const mountTaskQueryIslands: MountTaskQueryIslandsFn = (
  _container: HTMLElement,
  _ctx: TaskQueryIslandCtx,
): (() => void) => {
  // Phase 3: mount the shadcn toolbar / row-action menu / explain panel into
  // the anchors the row renderer emits; keep the cleanup that unmounts them.
  return () => {};
};