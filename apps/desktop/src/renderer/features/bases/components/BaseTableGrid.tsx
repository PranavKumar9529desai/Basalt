import { useEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { EnsureRangeResult } from "../hooks/useBaseTable";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import type { BaseCellValue, BaseResult, BaseRow } from "../types";
import type { BaseSort } from "./ListBody.helpers";
import {
  mountBaseTableGrid,
  type BaseTableGridInput,
  type NativeBaseTableGridHandle,
  type NativeTableRowHeight,
} from "./native/tableGrid";

export type TableRowHeight = NativeTableRowHeight;

interface BaseTableGridProps {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups: BaseResult["groups"];
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  rowHeight?: TableRowHeight;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number) => void;
  previewColumnIds?: string[] | null;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  onOpenPath?: (path: string, event?: ReactMouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  ensureRange?: (
    startIndex: number,
    endIndex: number,
  ) => Promise<EnsureRangeResult>;
  onNotice?: (message: string) => void;
  selectedPaths?: readonly string[];
  onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  onRefresh: () => Promise<void>;
}

function toNativeInput(p: BaseTableGridProps): BaseTableGridInput {
  return {
    rows: p.rows,
    sparseRows: p.sparseRows,
    totalCount: p.totalCount,
    groups: p.groups,
    columns: p.columns,
    gridTemplateColumns: p.gridTemplateColumns,
    rowHeight: p.rowHeight,
    sort: p.sort,
    previewColumnIds: p.previewColumnIds,
    selectedPaths: p.selectedPaths,
    onSortColumn: p.onSortColumn,
    onResizeColumn: p.onResizeColumn,
    onPreviewColumnOrder: p.onPreviewColumnOrder,
    onReorderColumns: p.onReorderColumns,
    onRowClick: (row, event) =>
      p.onRowClick(row, event as unknown as ReactMouseEvent | undefined),
    onOpenPath: p.onOpenPath
      ? (path, event) =>
          p.onOpenPath?.(path, event as unknown as ReactMouseEvent | undefined)
      : undefined,
    editor: p.editor,
    onVisibleRangeChange: p.onVisibleRangeChange,
    ensureRange: p.ensureRange,
    onNotice: p.onNotice,
    onToggleRowSelection: p.onToggleRowSelection,
    onDropToGroup: p.onDropToGroup,
    onRefresh: p.onRefresh,
  };
}

/**
 * Thin React host bridge over native `mountBaseTableGrid` (T38 / #637 proof
 * slice, ADR-0151). All virtualization, keyboard navigation, selection,
 * sorting, and inline editing run natively outside React.
 */
export function BaseTableGrid(props: BaseTableGridProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<NativeBaseTableGridHandle | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountBaseTableGrid(host, toNativeInput(propsRef.current));
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update(toNativeInput(props));
  });

  return <div ref={hostRef} className="flex min-h-0 flex-1 flex-col" />;
}
