/**
 * Sticky sortable header row builder for the native Bases table grid
 * (T38 / #637 proof slice, ADR-0151). Supports Alt+ArrowLeft/Right column
 * reordering through `mountVanillaButton`.
 */
import { createIconSvg } from "@workspace/icons";
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import { sashBorder } from "@workspace/ui/components/sash";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { reflowTiming } from "@workspace/ui/lib/reflowPlayer";
import { createSashInteraction } from "@workspace/ui/lib/sashInteraction";
import { cn } from "@workspace/ui/lib/utils";
import type { BaseResult } from "../../types";
import { nextColumnSort, type BaseSort } from "../ListBody.helpers";
import type { ColumnDragController } from "./tableGridColumnDrag";

export interface RenderTableGridHeaderArgs {
  readonly headerRow: HTMLDivElement;
  readonly headerButtons: Array<{ destroy(): void }>;
  readonly cols: BaseResult["columns"];
  readonly committedColumns: BaseResult["columns"];
  readonly gridTemplateColumns: string;
  readonly sort: BaseSort[];
  readonly hasResizeHandler: boolean;
  readonly onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  readonly onResizeColumn?: (columnId: string, width: number, commit?: boolean) => void;
  readonly onReorderColumns?: (ids: string[]) => void;
  readonly dragController?: ColumnDragController;
}

export function renderTableGridHeader(args: RenderTableGridHeaderArgs): void {
  const {
    headerRow,
    headerButtons,
    cols,
    committedColumns,
    gridTemplateColumns,
    sort,
    hasResizeHandler,
    onSortColumn,
    onResizeColumn,
    onReorderColumns,
    dragController,
  } = args;

  for (const b of headerButtons) b.destroy();
  headerButtons.length = 0;
  headerRow.replaceChildren();
  if (cols.length === 0) return;

  headerRow.style.gridTemplateColumns = gridTemplateColumns;
  headerRow.style.columnGap = "0";

  for (const column of cols) {
    const activeSort = sort.find((entry) => entry.property === column.id);
    const colWrap = document.createElement("div");
    colWrap.dataset.reflowKey = column.id;
    colWrap.className = cn(
      "group/col relative flex min-w-0 items-center",
      !hasResizeHandler && sashBorder("end"),
    );
    if (dragController) {
      colWrap.addEventListener("pointerdown", (event) => {
        dragController.onHeaderPointerDown(
          column.id,
          event as PointerEvent,
          colWrap,
        );
      });
    }

    if (onSortColumn) {
      const sortBtn = mountVanillaButton({
        type: "button",
        ariaLabel: `Sort by ${column.name}`,
        className:
          "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate px-3 py-2 text-left transition-colors hover:bg-[var(--sat-surface-3)]/50 hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          if (dragController?.consumeClickSuppression()) return;
          onSortColumn(column.id, nextColumnSort(sort, column.id));
        },
      });
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = column.name;
      sortBtn.element.appendChild(label);
      if (activeSort) {
        const arrow = createIconSvg(
          activeSort.direction === "desc" ? "arrow-down" : "arrow-up",
          {
            size: 11,
            className: "shrink-0 text-[var(--sat-accent-primary)]",
          },
        );
        if (arrow) sortBtn.element.appendChild(arrow);
      }
      sortBtn.element.addEventListener("keydown", (event) => {
        const keyEvent = event as KeyboardEvent;
        if (!keyEvent.altKey || !onReorderColumns) return;
        const dir =
          keyEvent.key === "ArrowLeft"
            ? -1
            : keyEvent.key === "ArrowRight"
              ? 1
              : 0;
        if (dir === 0) return;
        keyEvent.preventDefault();
        const ids = committedColumns.map((c) => c.id);
        const from = ids.indexOf(column.id);
        const to = from + dir;
        if (from < 0 || to < 0 || to >= ids.length) return;
        onReorderColumns(reorderIds(ids, from, to));
      });
      headerButtons.push(sortBtn);
      colWrap.appendChild(sortBtn.element);
    } else {
      const title = document.createElement("div");
      title.className = "truncate px-3 py-2";
      title.textContent = column.name;
      colWrap.appendChild(title);
    }

    if (onResizeColumn) {
      const sashEl = document.createElement("div");
      sashEl.className = "sat-sash";
      sashEl.dataset.sashOrientation = "vertical";
      sashEl.dataset.sashEdge = "end";
      const line = document.createElement("span");
      line.setAttribute("aria-hidden", "true");
      line.className = "sat-sash-line";
      sashEl.appendChild(line);
      let startWidth = 160;
      let travelled = 0;
      const interaction = createSashInteraction(sashEl, {
        orientation: "vertical",
        label: `Resize ${column.name}`,
        onStart: () => {
          sashEl.dataset.sashActive = "true";
          startWidth = colWrap.getBoundingClientRect().width || 160;
          travelled = 0;
        },
        onChange: (delta) => {
          travelled += delta.dx;
          onResizeColumn(
            column.id,
            Math.max(80, Math.round(startWidth + travelled)),
            false,
          );
        },
        onEnd: () => {
          delete sashEl.dataset.sashActive;
          if (travelled !== 0) {
            onResizeColumn(
              column.id,
              Math.max(80, Math.round(startWidth + travelled)),
              true,
            );
          }
        },
        onCancel: () => {
          delete sashEl.dataset.sashActive;
          if (travelled !== 0) onResizeColumn(column.id, startWidth, false);
        },
      });
      sashEl.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
      });
      headerButtons.push({
        destroy() {
          interaction.dispose();
          sashEl.remove();
        },
      });
      colWrap.appendChild(sashEl);
    }

    headerRow.appendChild(colWrap);
  }
}

export interface TableGridHeaderControllerOptions {
  readonly headerRow: HTMLDivElement;
  readonly headerButtons: Array<{ destroy(): void }>;
  readonly emptyEl: HTMLElement;
  readonly rootEl: HTMLElement;
  readonly getCols: () => BaseResult["columns"];
  readonly getCommittedColumns: () => BaseResult["columns"];
  readonly getGridTemplateColumns: () => string;
  readonly getSort: () => BaseSort[];
  readonly getOnSortColumn: () =>
    | ((columnId: string, nextSort: BaseSort[]) => void)
    | undefined;
  readonly getOnResizeColumn: () =>
    | ((columnId: string, width: number, commit?: boolean) => void)
    | undefined;
  readonly getOnReorderColumns: () =>
    | ((ids: string[]) => void)
    | undefined;
  readonly getDragController: () => ColumnDragController | undefined;
}

export interface TableGridHeaderController {
  render(): void;
}

export function mountTableGridHeader(
  options: TableGridHeaderControllerOptions,
): TableGridHeaderController {
  let lastSignature = "";
  let prevOrderKey = "";
  return {
    render() {
      const cols = options.getCols();
      const sort = options.getSort();
      const gridTemplateColumns = options.getGridTemplateColumns();
      options.headerRow.style.gridTemplateColumns = gridTemplateColumns;
      options.headerRow.style.columnGap = "0";
      const signature = JSON.stringify([
        cols.map((column) => [column.id, column.name]),
        sort.map((entry) => [entry.property, entry.direction]),
        Boolean(options.getOnSortColumn()),
        Boolean(options.getOnResizeColumn()),
        Boolean(options.getOnReorderColumns()),
      ]);
      if (signature === lastSignature) return;
      lastSignature = signature;
      const orderKey = cols.map((column) => column.id).join("\u0000");
      const shouldReflow = prevOrderKey !== "" && prevOrderKey !== orderKey;
      const beforeLefts = new Map<string, number>();
      if (shouldReflow) {
        for (const el of options.headerRow.querySelectorAll<HTMLElement>("[data-reflow-key]")) {
          const key = el.dataset.reflowKey;
          if (key) beforeLefts.set(key, el.getBoundingClientRect().left);
        }
      }
      prevOrderKey = orderKey;
      options.emptyEl.hidden = cols.length > 0;
      options.rootEl.hidden = cols.length === 0;
      renderTableGridHeader({
        headerRow: options.headerRow,
        headerButtons: options.headerButtons,
        cols,
        committedColumns: options.getCommittedColumns(),
        gridTemplateColumns,
        sort,
        hasResizeHandler: Boolean(options.getOnResizeColumn()),
        onSortColumn: options.getOnSortColumn()
          ? (columnId, nextSort) =>
              options.getOnSortColumn()?.(columnId, nextSort)
          : undefined,
        onResizeColumn: options.getOnResizeColumn()
          ? (columnId, width, commit) =>
              options.getOnResizeColumn()?.(columnId, width, commit)
          : undefined,
        onReorderColumns: options.getOnReorderColumns()
          ? (ids) => options.getOnReorderColumns()?.(ids)
          : undefined,
        dragController: options.getDragController(),
      });
      if (
        shouldReflow &&
        beforeLefts.size > 0 &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ) {
        const { duration, easing } = reflowTiming();
        for (const el of options.headerRow.querySelectorAll<HTMLElement>("[data-reflow-key]")) {
          const key = el.dataset.reflowKey;
          const oldLeft = key ? beforeLefts.get(key) : undefined;
          if (oldLeft === undefined || typeof el.animate !== "function") continue;
          const dx = oldLeft - el.getBoundingClientRect().left;
          if (Math.abs(dx) < 1) continue;
          el.animate(
            [{ transform: `translateX(${dx}px)` }, { transform: "translateX(0px)" }],
            { duration, easing },
          );
        }
      }
    },
  };
}
