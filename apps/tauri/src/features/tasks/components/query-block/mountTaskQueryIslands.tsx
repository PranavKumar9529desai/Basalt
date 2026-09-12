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
 * ONE React root per container: the shell renders every row menu through a
 * portal into its `[data-slot="task-row-actions"]` anchor, so a 663-row block
 * costs one reconciler instead of 663 `createRoot()`/`unmount()` cycles per
 * rebuild (the previously-observed mount storm). Each host call renders a
 * fresh shell, which re-reads the CURRENT anchors from the container — row
 * anchors are new elements after every content swap.
 *
 * Live mode only: the toolbar, row menus, and checkbox toggles mount when the
 * toggle/edit seams are present. Reading / search-preview surfaces render
 * DOM-only from the same shell.
 */
import type {
  MountTaskQueryIslandsFn,
  TaskQueryIslandCtx,
} from "@workspace/editor";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { TaskRowActions } from "./rowMenu";
import { TaskQueryToolbar } from "./toolbar";

/**
 * Pure shell: reads the container's current DOM anchors at render time and
 * portals the controls into them. Re-rendered (fresh root) on every host
 * call, so it always targets the live anchors of the latest content swap.
 */
function TaskQueryIslandShell({
  container,
  ctx,
}: {
  container: HTMLElement;
  ctx: TaskQueryIslandCtx;
}) {
  if (!ctx.isLive) return null;

  const toolbarAnchor = container.querySelector<HTMLElement>(
    '[data-slot="task-toolbar"]',
  );
  const rowAnchors = Array.from(
    container.querySelectorAll<HTMLElement>('[data-slot="task-row-actions"]'),
  );

  return (
    <>
      {toolbarAnchor
        ? createPortal(<TaskQueryToolbar ctx={ctx} />, toolbarAnchor)
        : null}
      {rowAnchors.map((anchor, index) => {
        const rowEl = anchor.closest<HTMLElement>(".cm-task-item");
        if (!rowEl) return null;
        return createPortal(
          <TaskRowActions
            rowEl={rowEl}
            onToggleTask={ctx.onToggleTask}
            onEditTask={ctx.onEditTask}
          />,
          anchor,
          index,
        );
      })}
    </>
  );
}

export const mountTaskQueryIslands: MountTaskQueryIslandsFn = (
  container: HTMLElement,
  ctx: TaskQueryIslandCtx,
): (() => void) => {
  // The shell renders only portals, so its root container is a detached node
  // that never touches the widget's own DOM subtree.
  const root = createRoot(document.createElement("div"));
  root.render(<TaskQueryIslandShell container={container} ctx={ctx} />);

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
    root.unmount();
    unlistenCheckbox?.();
    if (enabledIsland !== undefined && !enabledIsland) {
      container.classList.remove(islandClass);
    }
  };
};