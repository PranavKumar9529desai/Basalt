/**
 * Native Bases List header: sortable, resizable and pointer-reorderable
 * column controls over vanilla-primitive buttons (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { reflowTiming } from "@workspace/ui/lib/reflowPlayer";
import { createSashInteraction } from "@workspace/ui/lib/sashInteraction";
import { sashBorder } from "@workspace/ui/components/sash";
import type { BaseColumn } from "../../types";
import { nextColumnSort, type BaseSort } from "../ListBody.helpers";
import type { ColumnDragController } from "./tableGridColumnDrag";

export interface ListHeaderOptions {
  readonly headerEl: HTMLElement;
  readonly getColumns: () => BaseColumn[];
  readonly getGridTemplate: () => string;
  readonly getSort: () => BaseSort[];
  readonly getOnSortColumn: () => ((columnId: string, next: BaseSort[]) => void) | undefined;
  readonly getOnResizeColumn: () =>
    | ((columnId: string, width: number, commit?: boolean) => void)
    | undefined;
  readonly getOnReorderColumns: () => ((ids: string[]) => void) | undefined;
  readonly getDragController: () => ColumnDragController | undefined;
}

export interface ListHeaderHandle {
  render(): void;
  destroy(): void;
}

export function mountListHeader(options: ListHeaderOptions): ListHeaderHandle {
  let buttons: Array<{ destroy(): void }> = [];
  let signature = "";
  let prevOrderKey = "";

  const captureLefts = () => {
    const map = new Map<string, number>();
    for (const el of options.headerEl.querySelectorAll<HTMLElement>("[data-reflow-key]")) {
      const key = el.dataset.reflowKey;
      if (key) map.set(key, el.getBoundingClientRect().left);
    }
    return map;
  };

  const playOrderReflow = (before: Map<string, number>) => {
    if (
      before.size === 0 ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const { duration, easing } = reflowTiming();
    for (const el of options.headerEl.querySelectorAll<HTMLElement>("[data-reflow-key]")) {
      const key = el.dataset.reflowKey;
      const oldLeft = key ? before.get(key) : undefined;
      if (oldLeft === undefined || typeof el.animate !== "function") continue;
      const dx = oldLeft - el.getBoundingClientRect().left;
      if (Math.abs(dx) < 1) continue;
      el.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: "translateX(0px)" }],
        { duration, easing },
      );
    }
  };

  const clear = () => {
    for (const button of buttons) button.destroy();
    buttons = [];
    options.headerEl.replaceChildren();
  };

  const render = () => {
    const columns = options.getColumns();
    const gridTemplate = options.getGridTemplate();
    const sort = options.getSort();
    const nextSignature = JSON.stringify([
      columns.map((column) => [column.id, column.name]),
      sort.map((entry) => [entry.property, entry.direction]),
      Boolean(options.getOnSortColumn()),
      Boolean(options.getOnResizeColumn()),
      Boolean(options.getOnReorderColumns()),
    ]);
    options.headerEl.style.gridTemplateColumns = gridTemplate;
    options.headerEl.style.columnGap = "0";
    if (nextSignature === signature) return;
    signature = nextSignature;
    const orderKey = columns.map((column) => column.id).join("\u0000");
    const shouldReflow = prevOrderKey !== "" && prevOrderKey !== orderKey;
    const beforeLefts = shouldReflow ? captureLefts() : new Map<string, number>();
    prevOrderKey = orderKey;
    clear();
    if (columns.length === 0) return;

    for (const column of columns) {
      const activeSort = sort.find((entry) => entry.property === column.id);
      const colWrap = document.createElement("div");
      colWrap.dataset.reflowKey = column.id;
      colWrap.className = [
        "group/col relative flex min-w-0 items-center",
        options.getOnResizeColumn() ? "" : sashBorder("end"),
      ]
        .filter(Boolean)
        .join(" ");
      const dragController = options.getDragController();
      if (dragController) {
        colWrap.addEventListener("pointerdown", (event) => {
          dragController.onHeaderPointerDown(
            column.id,
            event as PointerEvent,
            colWrap,
          );
        });
      }

      const onSortColumn = options.getOnSortColumn();
      if (onSortColumn) {
        const sortBtn = mountVanillaButton({
          type: "button",
          ariaLabel: `Sort by ${column.name}`,
          className:
            "inline-flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-start gap-1 truncate rounded-none px-3 text-left font-medium text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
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
          sortBtn.element.appendChild(
            createIconSvg(
              activeSort.direction === "desc" ? "chevron-down" : "chevron-up",
              {
                size: 12,
                className: "shrink-0 text-[var(--sat-text-primary)]",
              },
            )!,
          );
        }
        sortBtn.element.addEventListener("keydown", (event) => {
          const keyEvent = event as KeyboardEvent;
          const reorder = options.getOnReorderColumns();
          if (!keyEvent.altKey || !reorder) return;
          const dir =
            keyEvent.key === "ArrowLeft"
              ? -1
              : keyEvent.key === "ArrowRight"
                ? 1
                : 0;
          if (dir === 0) return;
          keyEvent.preventDefault();
          const ids = columns.map((entry) => entry.id);
          const from = ids.indexOf(column.id);
          const to = from + dir;
          if (from < 0 || to < 0 || to >= ids.length) return;
          reorder(reorderIds(ids, from, to));
        });
        buttons.push(sortBtn);
        colWrap.appendChild(sortBtn.element);
      } else {
        const title = document.createElement("div");
        title.className = "truncate px-3 py-2";
        title.textContent = column.name;
        colWrap.appendChild(title);
      }

      const onResizeColumn = options.getOnResizeColumn();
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
        sashEl.addEventListener("pointerdown", (event) => event.stopPropagation());
        buttons.push({
          destroy() {
            interaction.dispose();
            sashEl.remove();
          },
        });
        colWrap.appendChild(sashEl);
      }
      options.headerEl.appendChild(colWrap);
    }
    if (shouldReflow) playOrderReflow(beforeLefts);
  };

  return {
    render,
    destroy() {
      clear();
      signature = "";
    },
  };
}
