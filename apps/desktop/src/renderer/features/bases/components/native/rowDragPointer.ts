/**
 * Pointer-driven row/card drag-to-group binding shared by every native Bases
 * layout. Drop targets are elements carrying `data-base-drop-group`.
 */
import {
  createPointerDragController,
  dropTargetAt,
  setDropHighlight,
  snapshotDropTargets,
  type DropTargetSnapshot,
  type PointerDragController,
} from "./pointerDrag";

export interface RowDragConfig {
  readonly controller: PointerDragController;
  readonly root: HTMLElement;
  readonly scrollEl?: HTMLElement | null;
  readonly rowId: string;
  readonly label: string;
  readonly onDropGroup: (groupId: string) => void;
}

const INTERACTIVE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [role='combobox'], [data-no-row-drag]";

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element && Boolean(target.closest(INTERACTIVE_SELECTOR))
  );
}

function buildRowGhost(label: string): HTMLElement {
  const ghost = document.createElement("div");
  ghost.setAttribute("aria-hidden", "true");
  ghost.setAttribute("data-row-drag-ghost", "");
  ghost.className =
    "pointer-events-none fixed left-0 top-0 flex h-7 max-w-64 items-center truncate rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]";
  ghost.textContent = label;
  return ghost;
}

export function beginRowDragFromPointer(
  event: PointerEvent,
  sourceEl: HTMLElement,
  config: RowDragConfig,
): void {
  if (isInteractiveTarget(event.target)) return;
  let targets: DropTargetSnapshot[] = [];
  let current: DropTargetSnapshot | null = null;
  config.controller.begin(event, sourceEl, {
    scrollEl: config.scrollEl,
    ghost: { element: buildRowGhost(config.label), offsetX: 16, offsetY: 14 },
    onActivate: () => {
      targets = snapshotDropTargets(config.root, "data-base-drop-group");
    },
    onScroll: () => {
      targets = snapshotDropTargets(config.root, "data-base-drop-group");
    },
    onMove: (x, y) => {
      const next = dropTargetAt(targets, x, y);
      current = setDropHighlight(current, next);
    },
    onDrop: (x, y) => {
      const next = dropTargetAt(targets, x, y);
      current = setDropHighlight(current, null);
      if (next) config.onDropGroup(next.id);
    },
    onCancel: () => {
      current = setDropHighlight(current, null);
    },
  });
}

export function attachRowDragPointer(
  element: HTMLElement,
  resolve: () => RowDragConfig | null,
): () => void {
  const onPointerDown = (event: PointerEvent) => {
    const config = resolve();
    if (!config) return;
    beginRowDragFromPointer(event, element, config);
  };
  element.addEventListener("pointerdown", onPointerDown);
  return () => element.removeEventListener("pointerdown", onPointerDown);
}

export { createPointerDragController };
export type { PointerDragController };
