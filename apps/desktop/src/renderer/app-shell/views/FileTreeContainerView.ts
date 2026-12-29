/**
 * Native pure-DOM container connecting `FileExplorerTree` to the host
 * `FileDragService` with a floating drag ghost pill (zero React portal).
 */
import { createIconSvg } from "@workspace/icons";
import { isMarkdownPath, stemOf } from "@workspace/utils/pure";
import {
  createFileDragService,
  type FileDragService,
} from "../../shared/file-dnd/fileDragService";
import type { FlatTreeNode } from "../../features/vault/types";
import {
  mountFileExplorerTree,
  type FileExplorerTreeCallbacks,
  type FileExplorerTreeHandle,
  type FileExplorerTreeState,
} from "./FileExplorerTree";

export interface FileTreeContainerOptions {
  readonly fileDrag?: FileDragService;
  readonly prefetchMarkdown?: (path: string) => void;
}

export interface FileTreeContainerHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FileExplorerTreeState>): void;
  focusSelected(): void;
  getVisibleCount(): number;
  destroy(): void;
}

function createDragGhost(): {
  update(fileName: string | null, x: number, y: number): void;
  destroy(): void;
} {
  let el: HTMLDivElement | null = null;
  let labelEl: HTMLSpanElement | null = null;

  return {
    update(fileName, x, y) {
      if (!fileName) {
        el?.remove();
        el = null;
        labelEl = null;
        return;
      }
      if (!el) {
        el = document.createElement("div");
        el.setAttribute("data-file-drag-ghost", "");
        el.className =
          "pointer-events-none fixed z-[100] flex items-center gap-2 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-2.5 py-1.5 sat-type-body text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]";
        const icon = createIconSvg("file-text", {
          size: 14,
          stroke: 2,
          className: "h-3.5 w-3.5 shrink-0 text-[var(--sat-accent-primary)]",
        });
        if (icon) el.appendChild(icon);
        labelEl = document.createElement("span");
        labelEl.className = "max-w-[200px] truncate";
        el.appendChild(labelEl);
        document.body.appendChild(el);
      }
      el.style.left = `${x + 12}px`;
      el.style.top = `${y + 10}px`;
      if (labelEl) labelEl.textContent = stemOf(fileName) || fileName;
    },
    destroy() {
      el?.remove();
      el = null;
      labelEl = null;
    },
  };
}

export function mountFileTreeContainerView(
  containerEl: HTMLElement,
  initialState: FileExplorerTreeState,
  callbacks: Omit<FileExplorerTreeCallbacks, "onDragStart">,
  options: FileTreeContainerOptions = {},
): FileTreeContainerHandle {
  const ownsDrag = !options.fileDrag;
  const fileDrag = options.fileDrag ?? createFileDragService();
  const ghost = createDragGhost();

  const syncGhost = () => {
    const file = fileDrag.getDraggedFile();
    const pos = fileDrag.getCursor();
    if (!file || !pos) {
      ghost.update(null, 0, 0);
      return;
    }
    ghost.update(file.name, pos.x, pos.y);
  };
  const unsubscribeDrag = fileDrag.subscribe(syncGhost);

  const handleDragStart = (node: FlatTreeNode, event: PointerEvent) => {
    if (node.kind !== "folder" && node.path && isMarkdownPath(node.path)) {
      options.prefetchMarkdown?.(node.path);
    }
    fileDrag.startPointerSession(
      node,
      event.clientX,
      event.clientY,
      event.button,
    );
  };

  const tree: FileExplorerTreeHandle = mountFileExplorerTree(
    containerEl,
    initialState,
    {
      ...callbacks,
      onDragStart: handleDragStart,
    },
  );

  return {
    element: tree.element,
    update(next) {
      tree.update(next);
    },
    focusSelected() {
      tree.focusSelected();
    },
    getVisibleCount() {
      return tree.getVisibleCount();
    },
    destroy() {
      unsubscribeDrag();
      ghost.destroy();
      tree.destroy();
      if (ownsDrag) fileDrag.dispose();
    },
  };
}
