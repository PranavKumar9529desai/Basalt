/**
 * Native Bases layout dispatcher (ADR-0151): mounts the active layout
 * (table, cards, list, kanban) into the host body and updates it in place.
 */
import type { BaseSort } from "../ListBody.helpers";
import type { EnsureRangeResult } from "../../lib/baseTableController";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import type {
  BaseCellValue,
  BaseColumn,
  BaseLayoutId,
  BaseResult,
  BaseRow,
} from "../../types";
import { mountCardsBody } from "./cardsBody";
import { mountKanbanBody } from "./kanbanBody";
import { mountListBody } from "./listBody";
import {
  mountBaseTableGrid,
  type BaseTableGridInput,
  type NativeBaseTableGridHandle,
  type NativeTableRowHeight,
} from "./tableGrid";

export type TableRowHeight = NativeTableRowHeight;

export interface BaseLayoutRenderContext {
  navKey: string;
  result: BaseResult | null;
  visibleRows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  columns: BaseColumn[];
  viewData: Record<string, unknown>;
  columnSizes: Record<string, number>;
  gridTemplateColumns: string;
  rowHeight: TableRowHeight;
  activeSort: BaseSort[];
  tableSelectedPaths: string[];
  groupByProp: string | null;
  imageProperty: string | undefined;
  refresh: () => Promise<void>;
  ensureRange: (startIndex: number, endIndex: number) => Promise<EnsureRangeResult>;
  onNotice: (message: string) => void;
  openNote: (
    path: string,
    eventOrMode?: "current" | "tab" | "split" | MouseEvent,
  ) => void;
  openRow: (row: BaseRow, event?: MouseEvent) => void;
  onRowClick: (row: BaseRow, event?: MouseEvent) => void;
  previewColumnIds: string[] | null;
  onPreviewColumnOrder: (ids: string[] | null) => void;
  onReorderColumns: (ids: string[]) => void;
  editor: PropertyEditorActions;
  onToggleTableRowSelection: (
    path: string,
    shiftKey: boolean,
    fallbackAnchor?: string | null,
  ) => void;
  onClearTableRowSelection: () => void;
  onSelectAllTableRows: () => void;
  onDropToGroup: (rowId: string, groupValue: BaseCellValue | null) => void;
  onSortChange: (nextSort: BaseSort[]) => void;
  onResizeColumn: (columnId: string, width: number) => void;
}

export interface NativeLayoutBodyHandle {
  update(context: BaseLayoutRenderContext): void;
  destroy(): void;
}

function toTableGridInput(value: BaseLayoutRenderContext): BaseTableGridInput {
  return {
    rows: value.visibleRows,
    sparseRows: value.sparseRows,
    totalCount: value.result?.available,
    groups: value.result?.groups ?? [],
    columns: value.columns,
    gridTemplateColumns: value.gridTemplateColumns,
    rowHeight: value.rowHeight,
    sort: value.activeSort,
    previewColumnIds: value.previewColumnIds,
    selectedPaths: value.tableSelectedPaths,
    identityProperty: value.result?.identity_property ?? "file.name",
    onSortColumn: (_columnId, nextSort) => value.onSortChange(nextSort),
    onResizeColumn: value.onResizeColumn,
    onPreviewColumnOrder: value.onPreviewColumnOrder,
    onReorderColumns: value.onReorderColumns,
    onRowClick: (row, event) => value.onRowClick(row, event),
    onOpenPath: (path, event) => value.openNote(path, event),
    editor: value.editor,
    onVisibleRangeChange: value.ensureRange,
    ensureRange: value.ensureRange,
    onNotice: value.onNotice,
    onToggleRowSelection: value.onToggleTableRowSelection,
    onClearRowSelection: value.onClearTableRowSelection,
    onSelectAllRows: value.onSelectAllTableRows,
    onDropToGroup: value.groupByProp ? value.onDropToGroup : undefined,
    onRefresh: value.refresh,
  };
}

function mountTable(
  host: HTMLElement,
  initial: BaseLayoutRenderContext,
  portalContainer?: HTMLElement,
): NativeLayoutBodyHandle {
  let navKey = initial.navKey;
  let grid: NativeBaseTableGridHandle | null = null;
  let root = document.createElement("div");
  root.className = "flex min-h-0 flex-1 flex-col";
  host.replaceChildren(root);
  grid = mountBaseTableGrid(root, toTableGridInput(initial), portalContainer);

  const destroyGrid = () => {
    grid?.destroy();
    grid = null;
  };
  const remount = (context: BaseLayoutRenderContext) => {
    destroyGrid();
    root = document.createElement("div");
    root.className = "flex min-h-0 flex-1 flex-col";
    host.replaceChildren(root);
    navKey = context.navKey;
    grid = mountBaseTableGrid(root, toTableGridInput(context), portalContainer);
  };

  return {
    update(context) {
      if (context.navKey !== navKey) {
        remount(context);
        return;
      }
      grid?.update(toTableGridInput(context));
    },
    destroy() {
      destroyGrid();
      root.remove();
    },
  };
}

export function mountNativeLayoutBody(
  host: HTMLElement,
  viewType: BaseLayoutId,
  initial: BaseLayoutRenderContext,
  portalContainer?: HTMLElement,
): NativeLayoutBodyHandle {
  if (viewType === "table") return mountTable(host, initial, portalContainer);

  const root = document.createElement("div");
  root.className = "min-h-0 flex-1";
  host.replaceChildren(root);

  if (viewType === "cards") {
    const body = mountCardsBody({
      rows: initial.visibleRows,
      sparseRows: initial.sparseRows,
      totalCount: initial.result?.available,
      columns: initial.columns,
      identityProperty: initial.result?.identity_property,
      groups: initial.result?.groups ?? [],
      cardSize:
        typeof initial.viewData.cardSize === "number"
          ? initial.viewData.cardSize
          : undefined,
      imageProperty: initial.imageProperty,
      imageAspectRatio:
        typeof initial.viewData.imageAspectRatio === "number"
          ? initial.viewData.imageAspectRatio
          : 1,
      editor: initial.editor,
      portalContainer,
      onDropToGroup: initial.groupByProp ? initial.onDropToGroup : undefined,
      onVisibleRangeChange: initial.ensureRange,
      onOpenPath: initial.openNote,
      onOpenRow: initial.openRow,
    });
    root.appendChild(body.element);
    return {
      update(context) {
        body.update({
          rows: context.visibleRows,
          sparseRows: context.sparseRows,
          totalCount: context.result?.available,
          columns: context.columns,
          identityProperty: context.result?.identity_property,
          groups: context.result?.groups ?? [],
          cardSize:
            typeof context.viewData.cardSize === "number"
              ? context.viewData.cardSize
              : undefined,
          imageProperty: context.imageProperty,
          imageAspectRatio:
            typeof context.viewData.imageAspectRatio === "number"
              ? context.viewData.imageAspectRatio
              : 1,
          editor: context.editor,
          portalContainer,
          onDropToGroup: context.groupByProp ? context.onDropToGroup : undefined,
          onVisibleRangeChange: context.ensureRange,
          onOpenPath: context.openNote,
          onOpenRow: context.openRow,
        });
      },
      destroy() {
        body.destroy();
        root.remove();
      },
    };
  }

  if (viewType === "list") {
    const body = mountListBody({
      rows: initial.visibleRows,
      sparseRows: initial.sparseRows,
      totalCount: initial.result?.available,
      groups: initial.result?.groups ?? [],
      columns: initial.columns,
      columnSizes: initial.columnSizes,
      identityProperty: initial.result?.identity_property,
      sort: initial.activeSort,
      previewColumnIds: initial.previewColumnIds,
      onSortColumn: (_columnId, nextSort) => initial.onSortChange(nextSort),
      onResizeColumn: initial.onResizeColumn,
      onPreviewColumnOrder: initial.onPreviewColumnOrder,
      onReorderColumns: initial.onReorderColumns,
      onDropToGroup: initial.groupByProp ? initial.onDropToGroup : undefined,
      editor: initial.editor,
      portalContainer,
      onVisibleRangeChange: initial.ensureRange,
      onOpenPath: initial.openNote,
      onOpenRow: initial.openRow,
    });
    root.appendChild(body.element);
    return {
      update(context) {
        body.update({
          rows: context.visibleRows,
          sparseRows: context.sparseRows,
          totalCount: context.result?.available,
          groups: context.result?.groups ?? [],
          columns: context.columns,
          columnSizes: context.columnSizes,
          identityProperty: context.result?.identity_property,
          sort: context.activeSort,
          previewColumnIds: context.previewColumnIds,
          onSortColumn: (_columnId, nextSort) => context.onSortChange(nextSort),
          onResizeColumn: context.onResizeColumn,
          onPreviewColumnOrder: context.onPreviewColumnOrder,
          onReorderColumns: context.onReorderColumns,
          onDropToGroup: context.groupByProp
            ? context.onDropToGroup
            : undefined,
          editor: context.editor,
          portalContainer,
          onVisibleRangeChange: context.ensureRange,
          onOpenPath: context.openNote,
          onOpenRow: context.openRow,
        });
      },
      destroy() {
        body.destroy();
        root.remove();
      },
    };
  }

  const body = mountKanbanBody({
    result: initial.result,
    visibleRows: initial.visibleRows,
    sparseRows: initial.sparseRows,
    totalCount: initial.result?.available,
    columns: initial.columns,
    onDropToGroup: initial.groupByProp ? initial.onDropToGroup : undefined,
    onVisibleRangeChange: initial.ensureRange,
  });
  root.appendChild(body.element);
  return {
    update(context) {
      body.update({
        result: context.result,
        visibleRows: context.visibleRows,
        sparseRows: context.sparseRows,
        totalCount: context.result?.available,
        columns: context.columns,
        onDropToGroup: context.groupByProp ? context.onDropToGroup : undefined,
        onVisibleRangeChange: context.ensureRange,
      });
    },
    destroy() {
      body.destroy();
      root.remove();
    },
  };
}
