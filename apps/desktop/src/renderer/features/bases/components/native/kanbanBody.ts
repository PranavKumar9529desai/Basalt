/**
 * Native Bases Kanban board (ADR-0151): grouped columns, full sparse counts,
 * virtualized row cards, drag-to-group drops, and visible-range loading.
 */
import { openBasesRow } from "../../lib/noteActions";
import { groupDropValue } from "../../lib/rowDrag";
import {
  groupSegments,
  segmentsFromLoadedRows,
} from "../../lib/sparseIndexSpace";
import type { BaseCellValue, BaseRow, BaseResult } from "../../types";
import { mountKanbanColumn, type NativeKanbanColumnHandle } from "./kanbanColumn";
import { createPointerDragController } from "./pointerDrag";
import type { GroupDropHandler } from "../../lib/rowDrag";

export {
  ROW_PATH_DRAG_TYPE,
  groupDropValue,
  resolveGroupDrop,
  startRowDrag,
  type GroupDropAction,
  type GroupDropHandler,
} from "../../lib/rowDrag";

export interface NativeKanbanBodyInput {
  result: BaseResult | null;
  visibleRows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  columns: BaseResult["columns"];
  onDropToGroup?: GroupDropHandler;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
}

export interface NativeKanbanBodyHandle {
  readonly element: HTMLElement;
  update(next: NativeKanbanBodyInput): void;
  destroy(): void;
}

interface ColumnSpec {
  id: string;
  label: string;
  count: number;
  flatStart: number;
  rows: readonly (BaseRow | undefined)[];
  group?: BaseResult["groups"][number] | null;
}

export function mountKanbanBody(
  initial: NativeKanbanBodyInput,
): NativeKanbanBodyHandle {
  let current = { ...initial };
  let disposed = false;
  const handles = new Map<string, NativeKanbanColumnHandle>();

  const root = document.createElement("div");
  root.className = "flex h-full w-full flex-col gap-3 p-3";
  const summary = document.createElement("div");
  summary.className = "flex flex-wrap gap-x-6 gap-y-2";
  const board = document.createElement("div");
  board.className = "flex flex-1 gap-3 overflow-x-auto";
  root.append(summary, board);
  const dragController = createPointerDragController();

  const identityProperty = () =>
    current.result?.identity_property ?? "file.name";
  const firstColumnId = () => current.columns[0]?.id ?? "";

  const buildColumns = (): ColumnSpec[] => {
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;
    if (sparseMode && current.sparseRows && current.totalCount !== undefined) {
      const groups = current.result?.groups ?? [];
      const segments =
        groupSegments(groups, current.totalCount) ??
        segmentsFromLoadedRows(
          current.sparseRows.filter((row): row is BaseRow => row !== undefined),
          groups,
        );
      return segments.map((segment) => ({
        id: segment.group?.id ?? "",
        label: segment.group?.label || "(Empty)",
        count: segment.count,
        flatStart: segment.flatStart,
        group: segment.group,
        rows: current.sparseRows!.slice(
          segment.flatStart,
          segment.flatStart + segment.count,
        ),
      }));
    }
    const byId = new Map(
      current.result?.groups.map((group) => [group.id, group]) ?? [],
    );
    const buckets = new Map<string, BaseRow[]>();
    for (const row of current.visibleRows) {
      const id = row.group ?? "";
      const bucket = buckets.get(id) ?? [];
      bucket.push(row);
      buckets.set(id, bucket);
    }
    return [...buckets.keys()].map((id) => {
      const rows = buckets.get(id) ?? [];
      return {
        id,
        label: byId.get(id)?.label || "(Empty)",
        count: rows.length,
        flatStart: 0,
        group: byId.get(id),
        rows,
      };
    });
  };

  const resolveGroupValue = (groupId: string): BaseCellValue | null => {
    if (groupId === "__empty__") return null;
    const column = buildColumns().find((entry) => entry.id === groupId);
    return column?.group ? groupDropValue(column.group) : null;
  };

  const openRow = (row: BaseRow) => {
    openBasesRow(row);
  };

  const render = () => {
    if (disposed) return;
    const columns = buildColumns();
    summary.replaceChildren(
      ...columns.map((column) => {
        const span = document.createElement("span");
        span.className =
          "sat-type-label text-[var(--sat-text-primary)]";
        span.textContent = `${column.label} (${column.count})`;
        return span;
      }),
    );
    const activeIds = new Set<string>();
    for (const column of columns) {
      const key = column.id || "__empty__";
      activeIds.add(key);
      let handle = handles.get(key);
      const input = {
        columnId: column.id,
        rows: column.rows,
        flatStart: column.flatStart,
        identityProperty: identityProperty(),
        firstColumnId: firstColumnId(),
        onVisibleRangeChange: current.onVisibleRangeChange,
        onDropToGroup: current.onDropToGroup,
        dragController,
        dropRoot: board,
        resolveGroupValue,
        groupValue: column.group ? groupDropValue(column.group) : null,
        onOpenRow: openRow,
      };
      if (!handle) {
        handle = mountKanbanColumn(input);
        handles.set(key, handle);
        board.appendChild(handle.element);
      } else {
        handle.update(input);
      }
    }
    for (const [key, handle] of handles) {
      if (activeIds.has(key)) continue;
      handles.delete(key);
      handle.destroy();
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      current = { ...next };
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      dragController.destroy();
      for (const handle of handles.values()) handle.destroy();
      handles.clear();
      root.remove();
    },
  };
}
