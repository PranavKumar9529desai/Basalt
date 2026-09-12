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
 * Live mode only: the toolbar, row menus, and checkbox toggles mount when the
 * toggle/edit seams are present. Reading / search-preview surfaces render
 * DOM-only from the same shell.
 */
import type {
  MountTaskQueryIslandsFn,
  TaskQueryIslandCtx,
} from "@workspace/editor";
import { createRoot } from "react-dom/client";
import { TaskRowActions } from "./rowMenu";
import { TaskQueryToolbar } from "./toolbar";

export const mountTaskQueryIslands: MountTaskQueryIslandsFn = (
  container: HTMLElement,
  ctx: TaskQueryIslandCtx,
): (() => void) => {
  const roots: Array<ReturnType<typeof createRoot>> = [];

  if (ctx.isLive) {
    const toolbarAnchor = container.querySelector<HTMLElement>(
      '[data-slot="task-toolbar"]',
    );
    if (toolbarAnchor) {
      const root = createRoot(toolbarAnchor);
      root.render(<TaskQueryToolbar ctx={ctx} />);
      roots.push(root);
    }
  }

  for (const anchor of container.querySelectorAll<HTMLElement>(
    '[data-slot="task-row-actions"]',
  )) {
    if (!ctx.isLive) break;
    const rowEl = anchor.closest<HTMLElement>(".cm-task-item");
    if (!rowEl) continue;
    const root = createRoot(anchor);
    root.render(
      <TaskRowActions
        rowEl={rowEl}
        onToggleTask={ctx.onToggleTask}
        onEditTask={ctx.onEditTask}
      />,
    );
    roots.push(root);
  }

  const islandClass = "cm-task-island";
  let enabledIsland: boolean | undefined;
  let unlistenCheckbox: (() => void) | undefined;
  if (ctx.onToggleTask) {
    const toggle = ctx.onToggleTask;
    enabledIsland = container.classList.contains(islandClass);
    container.classList.add(islandClass);
    const handler = (e: MouseEvent) => {
      const checkbox = (e.target as HTMLElement).closest<HTMLElement>(
        ".cm-task-checkbox",
      );
      if (!checkbox) return;
      const path = checkbox.dataset.path;
      const line = Number(checkbox.dataset.line ?? "0");
      if (path) toggle(path, line);
    };
    container.addEventListener("click", handler);
    unlistenCheckbox = () =>
      container.removeEventListener("click", handler);
  }

  return () => {
    for (const root of roots) root.unmount();
    unlistenCheckbox?.();
    if (enabledIsland !== undefined && !enabledIsland) {
      container.classList.remove(islandClass);
    }
  };
};