/**
 * Native Bases List layout (ADR-0151): sticky sortable/resizable/reorderable
 * header, virtualized rows with base groups and drag-to-group drops, sparse
 * placeholders, inline property editing and focus preservation.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core";
import { DisposableStore } from "@workspace/utils/pure";
import { orderColumnsByIds } from "../../lib/columnDrag";
import { rowKey } from "../../lib/rowIdentity";
import { groupDropValue, type GroupDropHandler } from "../../lib/rowDrag";
import {
  groupSegments,
  segmentsFromLoadedRows,
  visualCountForSegments,
  visualSlotAt,
  type GroupSegment,
} from "../../lib/sparseIndexSpace";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import type { BaseColumn, BaseRow, BaseResult } from "../../types";
import { listGridTemplate, resolveListColumns } from "../ListBody.helpers";
import { mountListHeader, type ListHeaderHandle } from "./listHeader";
import { createColumnDragController } from "./tableGridColumnDrag";
import { createPointerDragController } from "./pointerDrag";
import { buildListGroupHeader, buildListRow, type MountedListRow } from "./listRow";
import type { BaseSort } from "../ListBody.helpers";

const ROW_HEIGHT = 32;
const GROUP_HEADER_HEIGHT = 30;

export interface NativeListBodyInput {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups?: BaseResult["groups"];
  columns: BaseColumn[];
  columnSizes?: Record<string, number>;
  identityProperty?: string;
  sort?: BaseSort[];
  previewColumnIds?: string[] | null;
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number, commit?: boolean) => void;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onDropToGroup?: GroupDropHandler;
  onOpenPath?: (path: string, event?: MouseEvent) => void;
  onOpenRow?: (row: BaseRow, event?: MouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "options">;
  portalContainer?: HTMLElement;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
}

export interface NativeListBodyHandle {
  readonly element: HTMLElement;
  update(next: NativeListBodyInput): void;
  destroy(): void;
}

export function mountListBody(
  initial: NativeListBodyInput,
): NativeListBodyHandle {
  let current: NativeListBodyInput = { ...initial };
  let disposed = false;
  let editingCell: { key: string; colId: string } | null = null;
  let lastRange = "";
  const rows = new Map<string, MountedListRow>();
  let rowSignature = "";
  const rowStore = new DisposableStore();

  const root = document.createElement("div");
  root.className = "relative h-full w-full";
  const empty = document.createElement("div");
  empty.className = "h-full w-full p-4 sat-type-compact text-[var(--sat-text-muted)]";
  empty.textContent = "No results.";
  const scrollEl = document.createElement("div");
  scrollEl.className = "h-full overflow-auto";
  const headerEl = document.createElement("div");
  headerEl.className =
    "sticky top-0 z-10 grid items-center border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-label text-[var(--sat-text-muted)]";
  const listboxEl = document.createElement("div");
  listboxEl.setAttribute("role", "listbox");
  listboxEl.tabIndex = -1;
  listboxEl.setAttribute("aria-label", "Base contents");
  listboxEl.className = "relative";
  scrollEl.append(headerEl, listboxEl);

  const identityProperty = () =>
    current.identityProperty ?? current.columns[0]?.id ?? "file.name";
  const baseColumns = () =>
    resolveListColumns(current.columns, identityProperty());
  const displayColumns = () =>
    orderColumnsByIds(baseColumns(), current.previewColumnIds ?? null);
  const gridTemplate = () =>
    listGridTemplate(displayColumns(), current.columnSizes ?? {});

  let segments: GroupSegment[] = [];
  const flatRows = (): readonly (BaseRow | undefined)[] =>
    current.sparseRows ?? current.rows;
  const rowAtFlat = (flatIndex: number): BaseRow | undefined =>
    flatRows()[flatIndex];
  const rowCount = () => visualCountForSegments(segments, false);
  const computeSegments = () => {
    const groups = current.groups ?? [];
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;
    if (sparseMode && current.sparseRows && current.totalCount !== undefined) {
      segments =
        groupSegments(groups, current.totalCount) ??
        segmentsFromLoadedRows(
          current.sparseRows.filter((row): row is BaseRow => row !== undefined),
          groups,
        );
    } else {
      segments = segmentsFromLoadedRows(current.rows, groups);
    }
  };
  computeSegments();

  let render = (): void => {};
  const virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: rowCount(),
    getScrollElement: () => scrollEl,
    estimateSize: (index) =>
      visualSlotAt(index, segments, false)?.kind === "header"
        ? GROUP_HEADER_HEIGHT
        : ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 800, height: 400 },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) return;
        cb(rect);
      }),
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();

  const columnDrag = createColumnDragController({
    getColumns: () => displayColumns(),
    getCommittedIds: () => baseColumns().map((column) => column.id),
    getHeaderRects: () =>
      Array.from(headerEl.querySelectorAll<HTMLElement>("[data-reflow-key]"))
        .map((el) => {
          const id = el.dataset.reflowKey;
          if (!id) return null;
          const rect = el.getBoundingClientRect();
          return { id, left: rect.left, width: rect.width };
        })
        .filter((rect): rect is { id: string; left: number; width: number } => rect !== null),
    onPreviewOrder: (ids) => current.onPreviewColumnOrder?.(ids),
    onCommitOrder: (ids) => current.onReorderColumns?.(ids),
  });
  const rowDrag = createPointerDragController();
  rowStore.add(() => columnDrag.destroy());
  rowStore.add(() => rowDrag.destroy());
  rowStore.addEventListener(scrollEl, "scroll", () => {
    if (!editingCell) return;
    editingCell = null;
    render();
  });

  const groupValueById = (groupId: string) => {
    for (const segment of segments) {
      if (segment.group?.id === groupId) return groupDropValue(segment.group);
    }
    return null;
  };

  const headerHandle: ListHeaderHandle = mountListHeader({
    headerEl,
    getColumns: () => displayColumns(),
    getGridTemplate: () => gridTemplate(),
    getSort: () => current.sort ?? [],
    getOnSortColumn: () => current.onSortColumn,
    getOnResizeColumn: () => current.onResizeColumn,
    getOnReorderColumns: () => current.onReorderColumns,
    getDragController: () => columnDrag,
  });

  const teardownRow = (mounted: MountedListRow) => {
    for (const handle of mounted.handles) handle.destroy();
    mounted.handles.length = 0;
    mounted.store.dispose();
    mounted.el.remove();
  };

  render = () => {
    if (disposed) return;
    const count = rowCount();
    if (count === 0) {
      for (const mounted of rows.values()) teardownRow(mounted);
      rows.clear();
      root.replaceChildren(empty);
      return;
    }
    if (!scrollEl.isConnected) root.replaceChildren(scrollEl);
    headerHandle.render();

    const listColumns = displayColumns();
    const columnsKey = listColumns
      .map((column) => `${column.id}\u0000${column.name}`)
      .join("\u0001");
    const nextRowSignature = `${columnsKey}|${gridTemplate()}`;
    if (nextRowSignature !== rowSignature) {
      rowSignature = nextRowSignature;
      for (const mounted of rows.values()) teardownRow(mounted);
      rows.clear();
    }

    listboxEl.style.height = `${virtualizer.getTotalSize()}px`;
    if (!listboxEl.isConnected) scrollEl.appendChild(listboxEl);
    const items = virtualizer.getVirtualItems();
    const activeKeys = new Set<string>();
    let minFlat = Infinity;
    let maxFlat = -1;
    for (const item of items) {
      const slot = visualSlotAt(item.index, segments, false);
      if (slot?.kind === "header") {
        const key = `header:${slot.group.id}`;
        activeKeys.add(key);
        let mounted = rows.get(key);
        if (!mounted || mounted.sourceGroupId !== slot.group.id) {
          if (mounted) teardownRow(mounted);
          mounted = buildListGroupHeader(slot.group);
          rows.set(key, mounted);
          listboxEl.appendChild(mounted.el);
        }
        mounted.el.style.height = `${item.size}px`;
        mounted.el.style.transform = `translateY(${item.start}px)`;
        continue;
      }
      if (!slot || slot.kind !== "row") continue;
      minFlat = Math.min(minFlat, slot.flatIndex);
      maxFlat = Math.max(maxFlat, slot.flatIndex);
      const row = rowAtFlat(slot.flatIndex);
      if (!row) {
        const key = `placeholder:${slot.flatIndex}`;
        activeKeys.add(key);
        let placeholder = rows.get(key);
        if (!placeholder || placeholder.sourceRow) {
          if (placeholder) teardownRow(placeholder);
          const el = document.createElement("div");
          el.setAttribute("role", "option");
          el.setAttribute("aria-busy", "true");
          el.setAttribute("aria-label", `Loading row ${slot.flatIndex + 1}`);
          el.setAttribute("aria-selected", "false");
          el.dataset.listRowPlaceholder = String(slot.flatIndex);
          el.className =
            "absolute left-0 top-0 w-full border-b border-[var(--sat-layout-border)]/60";
          placeholder = {
            el,
            store: new DisposableStore(),
            handles: [],
            editingKey: null,
            editingColId: null,
          };
          rows.set(key, placeholder);
          listboxEl.appendChild(el);
        }
        placeholder.el.style.height = `${item.size}px`;
        placeholder.el.style.transform = `translateY(${item.start}px)`;
        continue;
      }
      const key = `row:${rowKey(row)}`;
      activeKeys.add(key);
      let mounted = rows.get(key);
      const editingKey = editingCell?.key ?? null;
      const editingColId = editingCell?.colId ?? null;
      const reuseEditing =
        mounted &&
        editingKey !== null &&
        mounted.editingKey === editingKey &&
        mounted.editingColId === editingColId &&
        mounted.sourceRow !== undefined &&
        rowKey(mounted.sourceRow) === editingKey;
      const editingStateMatches =
        mounted?.editingKey === editingKey &&
        mounted?.editingColId === editingColId;
      if (
        mounted &&
        !reuseEditing &&
        (mounted.sourceRow !== row || !editingStateMatches)
      ) {
        teardownRow(mounted);
        rows.delete(key);
        mounted = undefined;
      }
      if (!mounted) {
        mounted = buildListRow({
          row,
          item,
          virtualIndex: item.index,
          columns: listColumns,
          gridTemplate: gridTemplate(),
          identityProperty: identityProperty(),
          editingKey,
          editingColId,
          editor: current.editor,
          rowDrag,
          root,
          scrollEl,
          portalContainer: current.portalContainer,
          onDropToGroup: current.onDropToGroup,
          groupValueById,
          onOpenRow: current.onOpenRow,
          onOpenPath: current.onOpenPath,
          onStartEdit: (editKey, columnId) => {
            editingCell = { key: editKey, colId: columnId };
            render();
          },
          onCancelEdit: (editKey, columnId) => {
            if (editingCell?.key === editKey && editingCell.colId === columnId) {
              editingCell = null;
              render();
            }
          },
        });
        rows.set(key, mounted);
        listboxEl.appendChild(mounted.el);
      }
      mounted.el.style.height = `${item.size}px`;
      mounted.el.style.transform = `translateY(${item.start}px)`;
    }
    for (const [key, mounted] of rows) {
      if (activeKeys.has(key)) continue;
      rows.delete(key);
      teardownRow(mounted);
    }
    if (current.onVisibleRangeChange && maxFlat >= minFlat && items.length > 0) {
      const rangeKey = `${minFlat}:${maxFlat}`;
      if (rangeKey !== lastRange) {
        lastRange = rangeKey;
        current.onVisibleRangeChange(minFlat, maxFlat);
      }
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      current = { ...next };
      computeSegments();
      virtualizer.setOptions({
        ...virtualizer.options,
        count: rowCount(),
        estimateSize: (index) =>
          visualSlotAt(index, segments, false)?.kind === "header"
            ? GROUP_HEADER_HEIGHT
            : ROW_HEIGHT,
      });
      virtualizer._willUpdate();
      virtualizer.measure();
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      detachVirtualizer();
      headerHandle.destroy();
      rowStore.dispose();
      for (const mounted of rows.values()) teardownRow(mounted);
      rows.clear();
      root.remove();
    },
  };
}
