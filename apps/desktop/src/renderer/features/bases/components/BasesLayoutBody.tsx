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
import { BaseTableGrid, type TableRowHeight } from "./BaseTableGrid";
import { CardsBody } from "./CardsBody";
import { KanbanBody } from "./KanbanBody";
import { ListBody } from "./ListBody";
import type { BaseSort } from "./ListBody.helpers";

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
  table: (ctx) => (
    <BaseTableGrid
      key={ctx.navKey}
      rows={ctx.visibleRows}
      sparseRows={ctx.sparseRows}
      totalCount={ctx.result?.available}
      groups={ctx.result?.groups ?? []}
      columns={ctx.columns}
      gridTemplateColumns={ctx.gridTemplateColumns}
      rowHeight={ctx.rowHeight}
      sort={ctx.activeSort}
      onSortColumn={(_columnId, nextSort) => ctx.onSortChange(nextSort)}
      onResizeColumn={ctx.onResizeColumn}
      previewColumnIds={ctx.previewColumnIds}
      onPreviewColumnOrder={ctx.onPreviewColumnOrder}
      onReorderColumns={ctx.onReorderColumns}
      onRowClick={ctx.onRowClick}
      onOpenPath={ctx.openNote}
      editor={ctx.editor}
      onVisibleRangeChange={ctx.ensureRange}
      ensureRange={ctx.ensureRange}
      onNotice={ctx.onNotice}
      selectedPaths={ctx.tableSelectedPaths}
      onToggleRowSelection={ctx.onToggleTableRowSelection}
      onDropToGroup={ctx.groupByProp ? ctx.onDropToGroup : undefined}
      onRefresh={ctx.refresh}
    />
  ),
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
