/**
 * Context menu for the native Bases table grid (T38 / #637 proof slice,
 * ADR-0151): open row, copy/clear selected range, and refresh, with disabled
 * states derived from the current focus/editor at open time.
 */
import { mountVanillaMenu } from "@workspace/ui/components/ui/vanilla-primitive";
import type { Signal } from "@workspace/utils/pure";
import type { CellCoord } from "../../lib/cellCoord";
import type { BaseRow } from "../../types";
import type { TableGridRangeActions } from "./tableGridRange";

export interface TableGridContextMenuOptions {
  readonly container?: HTMLElement;
  readonly focusCell: Signal<CellCoord | null>;
  readonly rowAtFlat: (flatIndex: number) => BaseRow | undefined;
  readonly hasEditor: () => boolean;
  readonly onOpenRow: (row: BaseRow) => void;
  readonly rangeActions: TableGridRangeActions;
  readonly onRefresh: () => Promise<void>;
}

export interface TableGridContextMenuHandle {
  open(clientX?: number, clientY?: number): void;
  destroy(): void;
}

export function mountTableGridContextMenu(
  options: TableGridContextMenuOptions,
): TableGridContextMenuHandle {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.tabIndex = -1;
  anchorEl.style.position = "fixed";
  anchorEl.style.width = "0px";
  anchorEl.style.height = "0px";
  anchorEl.style.pointerEvents = "none";
  anchorEl.style.left = "0px";
  anchorEl.style.top = "0px";
  document.body.appendChild(anchorEl);

  const buildItems = () => {
    const focused = options.focusCell.get();
    const focusedRow = focused
      ? options.rowAtFlat(focused.rowIndex)
      : undefined;
    return [
      { value: "open", label: "Open selected note", disabled: !focusedRow },
      { value: "copy", label: "Copy selected cells", disabled: !focused },
      {
        value: "clear",
        label: "Clear selected cells",
        disabled: !focused || !options.hasEditor(),
      },
      { value: "refresh", label: "Refresh results" },
    ];
  };
  const menu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: anchorEl,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    ariaLabel: "Table actions",
    container: options.container,
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "Table actions",
    },
    items: buildItems(),
    onOpenChange: (open) => {
      if (!open) menu.setOpen(false);
    },
    onAction: (action) => {
      menu.setOpen(false);
      if (action === "open") {
        const focused = options.focusCell.get();
        const row = focused ? options.rowAtFlat(focused.rowIndex) : undefined;
        if (row) options.onOpenRow(row);
      } else if (action === "copy") {
        void options.rangeActions.copyRange();
      } else if (action === "clear") {
        void options.rangeActions.clearRange();
      } else if (action === "refresh") {
        void options.onRefresh();
      }
    },
  });
  return {
    open(clientX?: number, clientY?: number) {
      if (typeof clientX === "number" && typeof clientY === "number") {
        anchorEl.style.left = `${clientX + 2}px`;
        anchorEl.style.top = `${clientY + 2}px`;
      }
      menu.update({ items: buildItems(), open: true });
    },
    destroy() {
      menu.destroy();
      anchorEl.remove();
    },
  };
}
