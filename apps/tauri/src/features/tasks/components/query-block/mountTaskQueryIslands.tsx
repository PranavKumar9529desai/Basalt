/**
 * ```tasks widget mount host.
 *
 * The editor widget (packages/editor) emits a `.cm-task-result` shell with a
 * `[data-slot="cm-task-content"]` slot and hands this host the container +
 * render context AFTER the decoration walk. This host mounts ONE React root
 * per container — the full shadcn `TaskQueryBlock` (toolbar, grouped rows,
 * row menus, footer) — replacing the island/portal anchors. React never runs
 * on the typing path: mounting is deferred past the walk (ADR-019) and the
 * root is torn down on remount / destroy.
 *
 * Live mode only: surfaces without a host facet (reading / search-preview /
 * PDF export) keep the DOM-only shell the widget renders itself.
 */
import type {
  MountTaskQueryIslandsFn,
  TaskQueryIslandCtx,
} from "@workspace/editor";
import { createRoot } from "react-dom/client";
import { TaskQueryBlock } from "./TaskQueryBlock";

export const mountTaskQueryIslands: MountTaskQueryIslandsFn = (
  container: HTMLElement,
  ctx: TaskQueryIslandCtx,
): (() => void) => {
  const slot = container.querySelector<HTMLElement>(
    '[data-slot="cm-task-content"]',
  );
  if (!slot) return () => {};

  const root = createRoot(slot);
  root.render(<TaskQueryBlock ctx={ctx} />);

  return () => {
    root.unmount();
  };
};