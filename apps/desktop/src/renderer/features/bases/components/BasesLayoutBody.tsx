import { useEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import type { EnsureRangeResult } from "../hooks/useBaseTable";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import { getLayoutDefinition } from "../lib/table";
import type {
  BaseCellValue,
  BaseColumn,
  BaseLayoutDefinition,
  BaseLayoutId,
  BaseResult,
  BaseRow,
} from "../types";
import {
  mountBaseTableGrid,
  type BaseTableGridInput,
  type NativeBaseTableGridHandle,
  type NativeTableRowHeight,
} from "./native/tableGrid";
import { CardsBody } from "./CardsBody";
import { KanbanBody } from "./KanbanBody";
import { ListBody } from "./ListBody";
import type { BaseSort } from "./ListBody.helpers";

export type TableRowHeight = NativeTableRowHeight;

export interface BaseLayoutRenderContext {
  navKey: string;
  result: BaseResult | null;
  visibleRows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  columns: BaseColumn[];
  viewData: Record<string, unknown>;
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
    eventOrMode?: "current" | "tab" | "split" | ReactMouseEvent,
  ) => void;
  openRow: (row: BaseRow, event?: ReactMouseEvent) => void;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  previewColumnIds: string[] | null;
  onPreviewColumnOrder: (ids: string[] | null) => void;
  onReorderColumns: (ids: string[]) => void;
  editor: PropertyEditorActions;
  onToggleTableRowSelection: (path: string, shiftKey: boolean) => void;
  onDropToGroup: (rowId: string, groupValue: BaseCellValue | null) => void;
  onSortChange: (nextSort: BaseSort[]) => void;
  onResizeColumn: (columnId: string, width: number) => void;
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
    onSortColumn: (_columnId, nextSort) => value.onSortChange(nextSort),
    onResizeColumn: value.onResizeColumn,
    onPreviewColumnOrder: value.onPreviewColumnOrder,
    onReorderColumns: value.onReorderColumns,
    onRowClick: (row, event) => value.onRowClick(row, event as ReactMouseEvent | undefined),
    onOpenPath: (path, event) =>
      value.openNote(path, event as unknown as ReactMouseEvent | undefined),
    editor: value.editor,
    onVisibleRangeChange: value.ensureRange,
    ensureRange: value.ensureRange,
    onNotice: value.onNotice,
    onToggleRowSelection: value.onToggleTableRowSelection,
    onDropToGroup: value.groupByProp ? value.onDropToGroup : undefined,
    onRefresh: value.refresh,
  };
}

function TableGridHost({ ctx }: { ctx: BaseLayoutRenderContext }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeBaseTableGridHandle | null>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountBaseTableGrid(
      host,
      toTableGridInput(ctxRef.current),
    );
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update(toTableGridInput(ctx));
  });

  return <div ref={hostRef} className="flex min-h-0 flex-1 flex-col" />;
}

const LAYOUT_RENDERERS: Record<BaseLayoutId, (ctx: BaseLayoutRenderContext) => ReactNode> = {
  cards: (ctx) => (
    <CardsBody
      rows={ctx.visibleRows}
      sparseRows={ctx.sparseRows}
      totalCount={ctx.result?.available}
      columns={ctx.columns}
      identityProperty={ctx.result?.identity_property}
      groups={ctx.result?.groups ?? []}
      cardSize={typeof ctx.viewData.cardSize === "number" ? ctx.viewData.cardSize : undefined}
      imageProperty={ctx.imageProperty}
      imageAspectRatio={
        typeof ctx.viewData.imageAspectRatio === "number" ? ctx.viewData.imageAspectRatio : 1
      }
      editor={ctx.editor}
      onDropToGroup={ctx.groupByProp ? ctx.onDropToGroup : undefined}
      onVisibleRangeChange={ctx.ensureRange}
      onOpenPath={ctx.openNote}
      onOpenRow={ctx.openRow}
    />
  ),
  list: (ctx) => (
    <ListBody
      rows={ctx.visibleRows}
      sparseRows={ctx.sparseRows}
      totalCount={ctx.result?.available}
      columns={ctx.columns}
      identityProperty={ctx.result?.identity_property}
      sort={ctx.activeSort}
      onSortColumn={(_columnId, nextSort) => ctx.onSortChange(nextSort)}
      editor={ctx.editor}
      onVisibleRangeChange={ctx.ensureRange}
      onOpenPath={ctx.openNote}
      onOpenRow={ctx.openRow}
    />
  ),
  kanban: (ctx) => (
    <KanbanBody
      result={ctx.result}
      visibleRows={ctx.visibleRows}
      sparseRows={ctx.sparseRows}
      totalCount={ctx.result?.available}
      columns={ctx.columns}
      onDropToGroup={ctx.groupByProp ? ctx.onDropToGroup : undefined}
      onVisibleRangeChange={ctx.ensureRange}
    />
  ),
  table: (ctx) => <TableGridHost key={ctx.navKey} ctx={ctx} />,
};

function getRenderableLayout(
  viewType: BaseLayoutId,
): BaseLayoutDefinition<BaseLayoutRenderContext> & {
  render: (ctx: BaseLayoutRenderContext) => ReactNode;
} {
  const def = getLayoutDefinition(viewType);
  return {
    ...def,
    render: LAYOUT_RENDERERS[def.id],
  };
}

export interface BasesLayoutBodyProps {
  viewType: BaseLayoutId;
  context: BaseLayoutRenderContext;
}

/** Dispatches the active Base layout through `BaseLayoutDefinition.render`. */
export function BasesLayoutBody({ viewType, context }: BasesLayoutBodyProps) {
  const layout = getRenderableLayout(viewType);
  const body = layout.render(context);
  return viewType === "table" ? body : <div className="min-h-0 flex-1">{body}</div>;
}
