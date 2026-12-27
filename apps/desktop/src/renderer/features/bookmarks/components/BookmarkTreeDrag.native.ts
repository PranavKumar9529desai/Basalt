/**
 * Native pointer drag-and-drop controller for bookmark tree rows (ADR-0151).
 * Uses cached row rects captured on drag activation, supports reordering
 * before/after any row and dropping inside groups (including empty groups),
 * and cancels cleanly on Escape or pointercancel. A left-edge vertical pill
 * is the only drop target indicator; there is no floating drag preview.
 */
export interface BookmarkDropTarget {
  readonly parentGroupId: string | null;
  readonly index: number;
  readonly mode: "before" | "after" | "inside";
  readonly rowEl: HTMLElement | null;
  readonly rootEnd: boolean;
}

export interface BookmarkTreeDragCallbacks {
  onMove(id: string, parentGroupId: string | null, index: number): void;
}

interface RowRect {
  readonly el: HTMLElement;
  readonly id: string;
  readonly type: "item" | "group";
  readonly parentGroupId: string | null;
  readonly index: number;
  readonly rect: DOMRect;
}

const DRAG_THRESHOLD_PX = 5;
const DROP_TARGET_BG = "bg-[var(--sat-wash-accent)]";
const PILL_WIDTH_PX = 2;
const PILL_LEFT_INSET_PX = 4;
const PILL_VERTICAL_INSET_PX = 6;
const PILL_MIN_HEIGHT_PX = 8;
const ROOT_END_PILL_HEIGHT_PX = 16;
const ROOT_END_PILL_GAP_PX = 2;

function isInteractiveExclude(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, form, [data-bookmark-action="true"]',
    ),
  );
}

function visualRowOf(wrap: HTMLElement): HTMLElement {
  return (
    wrap.querySelector<HTMLElement>('[data-bookmark-row="true"]') ?? wrap
  );
}

export function createBookmarkTreeDrag(
  containerEl: HTMLElement,
  callbacks: BookmarkTreeDragCallbacks,
): { destroy(): void } {
  const indicator = document.createElement("div");
  indicator.setAttribute("aria-hidden", "true");
  indicator.setAttribute("data-testid", "bookmark-drop-indicator");
  indicator.style.position = "fixed";
  indicator.style.width = `${PILL_WIDTH_PX}px`;
  indicator.style.pointerEvents = "none";
  indicator.style.zIndex = "70";
  indicator.className =
    "pointer-events-none fixed z-[70] rounded-full bg-[var(--sat-accent-primary)]";

  let pointerId: number | null = null;
  let draggedId: string | null = null;
  let startX = 0;
  let startY = 0;
  let active = false;
  let rowRects: RowRect[] = [];
  let containerRect: DOMRect | null = null;
  let panelRect: DOMRect | null = null;
  let highlightedWrap: HTMLElement | null = null;
  let highlightedRow: HTMLElement | null = null;
  let draggedEl: HTMLElement | null = null;
  let draggedPrevOpacity = "";
  let currentTarget: BookmarkDropTarget | null = null;

  const clearHighlight = (): void => {
    if (highlightedWrap) {
      highlightedWrap.removeAttribute("data-drop-inside");
      highlightedWrap = null;
    }
    if (highlightedRow) {
      highlightedRow.classList.remove(
        DROP_TARGET_BG,
        "ring-1",
        "ring-inset",
        "ring-[var(--sat-accent-primary)]",
      );
      highlightedRow = null;
    }
  };

  const hideIndicator = (): void => {
    indicator.remove();
  };

  const clearDraggedVisual = (): void => {
    if (!draggedEl) return;
    draggedEl.style.opacity = draggedPrevOpacity;
    delete draggedEl.dataset.bookmarkDragging;
    draggedEl = null;
    draggedPrevOpacity = "";
  };

  const reset = (): void => {
    clearHighlight();
    hideIndicator();
    clearDraggedVisual();
    pointerId = null;
    draggedId = null;
    active = false;
    rowRects = [];
    containerRect = null;
    panelRect = null;
    currentTarget = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("keydown", onKeyDown);
  };

  const captureRects = (): void => {
    containerRect = containerEl.getBoundingClientRect();
    panelRect = (containerEl.parentElement ?? containerEl).getBoundingClientRect();
    const nodes = containerEl.querySelectorAll<HTMLElement>("[data-bookmark-id]");
    rowRects = [];
    for (const el of nodes) {
      const id = el.dataset.bookmarkId;
      if (!id) continue;
      rowRects.push({
        el,
        id,
        type: el.dataset.bookmarkType === "group" ? "group" : "item",
        parentGroupId: el.dataset.bookmarkParent || null,
        index: Number(el.dataset.bookmarkIndex ?? "0"),
        rect: el.getBoundingClientRect(),
      });
    }
  };

  const hitTest = (
    clientX: number,
    clientY: number,
  ): BookmarkDropTarget | null => {
    if (
      rowRects.length === 0 ||
      !containerRect ||
      !panelRect ||
      clientX < containerRect.left ||
      clientX > containerRect.right ||
      clientY < panelRect.top ||
      clientY > panelRect.bottom
    ) {
      return null;
    }
    for (const row of rowRects) {
      if (row.id === draggedId) continue;
      const { top, bottom, height } = row.rect;
      if (clientY >= top && clientY <= bottom) {
        const offset = clientY - top;
        if (
          row.type === "group" &&
          offset >= height * 0.25 &&
          offset <= height * 0.75
        ) {
          return {
            parentGroupId: row.id,
            index: Number(row.el.dataset.bookmarkChildCount ?? "0"),
            mode: "inside",
            rowEl: row.el,
            rootEnd: false,
          };
        }
        const before = offset < height / 2;
        return {
          parentGroupId: row.parentGroupId,
          index: before ? row.index : row.index + 1,
          mode: before ? "before" : "after",
          rowEl: row.el,
          rootEnd: false,
        };
      }
    }
    const last = rowRects[rowRects.length - 1]!;
    if (clientY > last.rect.bottom) {
      const rootCount = rowRects.filter((r) => r.parentGroupId === null).length;
      return {
        parentGroupId: null,
        index: rootCount,
        mode: "after",
        rowEl: last.el,
        rootEnd: true,
      };
    }
    return null;
  };

  const beginDragVisual = (): void => {
    if (!draggedEl) return;
    draggedPrevOpacity = draggedEl.style.opacity;
    draggedEl.style.opacity = "0.45";
    draggedEl.dataset.bookmarkDragging = "true";
  };

  const renderTarget = (target: BookmarkDropTarget | null): void => {
    clearHighlight();
    if (!target || !target.rowEl) {
      hideIndicator();
      return;
    }
    if (target.mode === "inside") {
      target.rowEl.setAttribute("data-drop-inside", "true");
      const row = visualRowOf(target.rowEl);
      row.classList.add(
        DROP_TARGET_BG,
        "ring-1",
        "ring-inset",
        "ring-[var(--sat-accent-primary)]",
      );
      highlightedWrap = target.rowEl;
      highlightedRow = row;
    }
    const anchorRect = target.rootEnd
      ? containerEl.getBoundingClientRect()
      : target.rowEl.getBoundingClientRect();
    indicator.style.left = `${anchorRect.left + PILL_LEFT_INSET_PX}px`;
    if (target.rootEnd) {
      const lastBottom = rowRects.reduce(
        (bottom, row) => Math.max(bottom, row.rect.bottom),
        target.rowEl.getBoundingClientRect().bottom,
      );
      indicator.style.top = `${lastBottom + ROOT_END_PILL_GAP_PX}px`;
      indicator.style.height = `${ROOT_END_PILL_HEIGHT_PX}px`;
    } else {
      const height = Math.max(
        PILL_MIN_HEIGHT_PX,
        anchorRect.height - PILL_VERTICAL_INSET_PX * 2,
      );
      indicator.style.top = `${anchorRect.top + PILL_VERTICAL_INSET_PX}px`;
      indicator.style.height = `${height}px`;
    }
    if (!indicator.isConnected) document.body.appendChild(indicator);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId || !draggedId) return;
    if (!active) {
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      active = true;
      captureRects();
      beginDragVisual();
    }
    currentTarget = hitTest(event.clientX, event.clientY);
    renderTarget(currentTarget);
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return;
    const id = draggedId;
    const target = currentTarget;
    const wasActive = active;
    reset();
    if (wasActive && id && target) {
      callbacks.onMove(id, target.parentGroupId, target.index);
    }
  };

  const onPointerCancel = (): void => {
    reset();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") reset();
  };

  const onPointerDown = (raw: Event): void => {
    const event = raw as PointerEvent;
    if (event.button !== 0 || pointerId !== null) return;
    if (isInteractiveExclude(event.target)) return;
    const rowEl = (event.target as Element | null)?.closest<HTMLElement>(
      "[data-bookmark-id]",
    );
    if (!rowEl || !containerEl.contains(rowEl)) return;
    const id = rowEl.dataset.bookmarkId;
    if (!id) return;
    pointerId = event.pointerId;
    draggedId = id;
    draggedEl = rowEl;
    startX = event.clientX;
    startY = event.clientY;
    active = false;
    currentTarget = null;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
  };

  containerEl.addEventListener("pointerdown", onPointerDown);

  return {
    destroy() {
      containerEl.removeEventListener("pointerdown", onPointerDown);
      reset();
    },
  };
}
