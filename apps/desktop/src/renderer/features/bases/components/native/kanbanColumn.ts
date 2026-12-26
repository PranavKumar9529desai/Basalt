/**
 * Native virtualized Bases Kanban group column (ADR-0151): one scroll
 * container per group with card buttons, drag-to-group drops, and sparse
 * visible-range reporting over `@tanstack/virtual-core`.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { stemOf } from "@workspace/utils/pure";
import { formatCell } from "../../lib/formatCell";
import { identityTitle, rowKey } from "../../lib/rowIdentity";
import { DisposableStore } from "@workspace/utils/pure";
import { attachRowDragPointer } from "./rowDragPointer";
import type { PointerDragController } from "./pointerDrag";
import type { BaseCellValue, BaseRow } from "../../types";

const ROW_HEIGHT = 46;
const INITIAL_RECT = Object.freeze({ width: 300, height: 600 });

export interface NativeKanbanColumnInput {
  rows: readonly (BaseRow | undefined)[];
  flatStart?: number;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  columnId: string;
  identityProperty: string;
  firstColumnId: string;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  dragController?: PointerDragController;
  dropRoot?: HTMLElement;
  resolveGroupValue?: (groupId: string) => BaseCellValue | null;
  groupValue?: BaseCellValue | null;
  onOpenRow: (row: BaseRow) => void;
}

export interface NativeKanbanColumnHandle {
  readonly element: HTMLElement;
  update(next: NativeKanbanColumnInput): void;
  destroy(): void;
}

export function mountKanbanColumn(
  initial: NativeKanbanColumnInput,
): NativeKanbanColumnHandle {
  const disposables = new DisposableStore();
  let current = { ...initial };
  let rowStore = new DisposableStore();
  let disposed = false;
  let lastRange = "";

  const root = document.createElement("div");
  root.dataset.kanbanColumn = initial.columnId;
  root.dataset.baseDropGroup = initial.columnId || "__empty__";
  root.className =
    "flex min-h-0 w-[300px] shrink-0 flex-col gap-2 rounded-lg bg-[var(--sat-surface-3)] p-2 data-[drop-target=true]:outline data-[drop-target=true]:outline-1 data-[drop-target=true]:outline-[var(--sat-accent-primary)]";

  const scrollEl = document.createElement("div");
  scrollEl.className = "min-h-0 flex-1 overflow-y-auto";
  const innerEl = document.createElement("div");
  innerEl.className = "relative w-full";
  scrollEl.appendChild(innerEl);
  root.appendChild(scrollEl);

  let render = (): void => {};
  const virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: initial.rows.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: INITIAL_RECT,
    observeElementRect: (instance, callback) =>
      observeElementRect(instance, (rect) => {
        // Keep the initial viewport until the column is actually laid out: a
        // zero-size measurement (hidden column, jsdom) would collapse the window.
        if (rect.width > 0 && rect.height > 0) callback(rect);
      }),
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();

  render = () => {
    if (disposed) return;
    rowStore.dispose();
    rowStore = new DisposableStore();
    innerEl.replaceChildren();
    innerEl.style.height = `${virtualizer.getTotalSize()}px`;
    const items = virtualizer.getVirtualItems();
    const { rows, flatStart = 0, identityProperty, firstColumnId } = current;
    for (const virtualRow of items) {
      const index = virtualRow.index;
      const row = rows[index];
      const rowEl = document.createElement("div");
      rowEl.className = "absolute w-full pb-2";
      rowEl.style.top = "0";
      rowEl.style.left = "0";
      rowEl.style.transform = `translateY(${virtualRow.start}px)`;
      rowEl.style.height = `${virtualRow.size}px`;
      if (!row) {
        const flatIndex = flatStart + index;
        rowEl.setAttribute("aria-busy", "true");
        rowEl.dataset.kanbanRowPlaceholder = String(flatIndex);
        innerEl.appendChild(rowEl);
        continue;
      }
      rowEl.dataset.rowKey = rowKey(row);
      const draggable =
        Boolean(current.onDropToGroup && current.dragController) &&
        !row.is_folder;
      const card = mountVanillaButton({
        type: "button",
        className:
          "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left",
        onClick: () => current.onOpenRow(row),
      });
      const titleText =
        identityTitle(row, identityProperty) ??
        formatCell(row.cells[firstColumnId]);
      const body = document.createElement("span");
      body.className = "min-w-0 flex-1";
      const title = document.createElement("span");
      title.className =
        "block truncate sat-type-compact text-[var(--sat-text-primary)]";
      title.textContent = titleText;
      body.appendChild(title);
      if (identityProperty !== "file.name") {
        const path = document.createElement("span");
        path.className =
          "block truncate sat-type-micro text-[var(--sat-text-muted)]";
        path.textContent = stemOf(row.path);
        body.appendChild(path);
      }
      card.element.appendChild(body);
      if (draggable) {
        const rowId = rowKey(row);
        rowStore.add(
          attachRowDragPointer(card.element, () =>
            current.onDropToGroup && current.dragController
              ? {
                  controller: current.dragController,
                  root: current.dropRoot ?? root,
                  scrollEl,
                  rowId,
                  label: titleText,
                  onDropGroup: (groupId) => {
                    current.onDropToGroup?.(
                      rowId,
                      current.resolveGroupValue
                        ? current.resolveGroupValue(groupId)
                        : current.groupValue ?? null,
                    );
                  },
                }
              : null,
          ),
        );
      }
      rowStore.add(() => card.destroy());
      rowEl.appendChild(card.element);
      innerEl.appendChild(rowEl);
    }
    if (current.onVisibleRangeChange && items.length > 0) {
      const first = flatStart + items[0]!.index;
      const last = flatStart + items[items.length - 1]!.index;
      const rangeKey = `${first}:${last}`;
      if (rangeKey !== lastRange) {
        lastRange = rangeKey;
        current.onVisibleRangeChange(first, last);
      }
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      current = { ...next };
      root.dataset.kanbanColumn = next.columnId;
      root.dataset.baseDropGroup = next.columnId || "__empty__";
      virtualizer.setOptions({
        ...virtualizer.options,
        count: next.rows.length,
      });
      virtualizer._willUpdate();
      virtualizer.measure();
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      detachVirtualizer();
      rowStore.dispose();
      disposables.dispose();
      root.remove();
    },
  };
}
