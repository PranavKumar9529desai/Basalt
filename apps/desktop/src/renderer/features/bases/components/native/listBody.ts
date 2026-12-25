/**
 * Native Bases List layout (ADR-0151): sticky sortable header, virtualized
 * rows over `@tanstack/virtual-core`, sparse placeholders, inline property
 * editing, and keyboard/focus preservation across updates.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core";
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { stemOf } from "@workspace/utils/pure";
import { openBasesNote } from "../../lib/noteActions";
import { propertyEditFromOp } from "../../lib/propertyEditorController";
import { rowKey } from "../../lib/rowIdentity";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import type { BaseRow, BaseResult } from "../../types";
import {
  formatListCell,
  listHeaderGridTemplate,
  listRowTitle,
  nextColumnSort,
  resolveListColumns,
  type BaseSort,
} from "../ListBody.helpers";
import { mountPropertyCell, type PropertyCellHandle } from "./propertyCell";

const ROW_HEIGHT = 32;

export interface NativeListBodyInput {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  columns: BaseResult["columns"];
  identityProperty?: string;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onOpenPath?: (path: string, event?: MouseEvent) => void;
  onOpenRow?: (row: BaseRow, event?: MouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
}

export interface NativeListBodyHandle {
  readonly element: HTMLElement;
  update(next: NativeListBodyInput): void;
  destroy(): void;
}

interface MountedRow {
  el: HTMLElement;
  store: DisposableStore;
  handles: PropertyCellHandle[];
  editingKey: string | null;
  editingColId: string | null;
  sourceRow?: BaseRow;
}

interface HeaderButton {
  element: HTMLElement;
  arrowHost: HTMLElement;
  destroy(): void;
}

export function mountListBody(
  initial: NativeListBodyInput,
): NativeListBodyHandle {
  let current: NativeListBodyInput = { ...initial };
  let disposed = false;
  let editingCell: { key: string; colId: string } | null = null;
  let lastRange = "";
  const rows = new Map<string, MountedRow>();
  let headerButtons: HeaderButton[] = [];
  let headerColumnsKey = "";
  let rowStore = new DisposableStore();

  const root = document.createElement("div");
  root.className = "relative h-full w-full";
  const empty = document.createElement("div");
  empty.className =
    "h-full w-full p-4 sat-type-compact text-[var(--sat-text-muted)]";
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

  const rowCount = () => {
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;
    return sparseMode ? current.totalCount! : current.rows.length;
  };

  let render = (): void => {};
  const virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: rowCount(),
    getScrollElement: () => scrollEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 800, height: 400 },
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();

  const teardownRow = (mounted: MountedRow) => {
    for (const handle of mounted.handles) handle.destroy();
    mounted.handles.length = 0;
    mounted.store.dispose();
    mounted.el.remove();
  };

  const buildRow = (
    row: BaseRow,
    item: { start: number; size: number },
    virtualIndex: number,
  ): MountedRow => {
    const store = new DisposableStore();
    const handles: PropertyCellHandle[] = [];
    const key = rowKey(row);
    const identityProperty = current.identityProperty ?? "file.name";
    const listColumns = resolveListColumns(current.columns, identityProperty);
    const headerGridTemplate = listHeaderGridTemplate(listColumns);
    const el = document.createElement("div");
    el.setAttribute("role", "option");
    el.tabIndex = virtualIndex === 0 ? 0 : -1;
    el.setAttribute("aria-selected", "false");
    el.setAttribute("aria-label", listRowTitle(row, identityProperty));
    el.dataset.rowPath = row.path;
    el.className = "group absolute left-0 top-0 w-full transition-colors";
    el.style.height = `${item.size}px`;
    el.style.transform = `translateY(${item.start}px)`;

    const inner = document.createElement("div");
    inner.dataset.gridCardKey = key;
    inner.dataset.cardSurface = "true";
    inner.className =
      "grid h-full w-full items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70";
    inner.style.gridTemplateColumns = headerGridTemplate;
    inner.style.columnGap = "0";
    el.appendChild(inner);

    const openRow = (event: MouseEvent) => {
      if (current.onOpenRow) current.onOpenRow(row, event);
      else (current.onOpenPath ?? openBasesNote)(row.path, event);
    };
    store.addEventListener(el, "click", (event) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, button, select, [role='combobox'], [data-property-link]",
        )
      ) {
        return;
      }
      openRow(event as MouseEvent);
    });
    store.addEventListener(el, "keydown", (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key !== "Enter" && keyEvent.key !== " ") return;
      const target = keyEvent.target as HTMLElement | null;
      if (target !== el) return;
      keyEvent.preventDefault();
      openRow(keyEvent as unknown as MouseEvent);
    });

    for (const column of listColumns) {
      if (column.id === "file.name") {
        const cell = document.createElement("div");
        cell.className = "flex min-w-0 items-center gap-2 px-3";
        const icon = createIconSvg("file-text", {
          size: 14,
          className: "shrink-0 text-[var(--sat-text-muted)]",
        });
        if (icon) cell.appendChild(icon);
        const title = document.createElement("span");
        title.className =
          "truncate sat-type-compact text-[var(--sat-text-primary)]";
        title.textContent = listRowTitle(row, identityProperty);
        cell.appendChild(title);
        inner.appendChild(cell);
        continue;
      }
      if (column.id === "file.mtime" || column.id === "file.ctime") {
        const formatted = formatListCell(row.cells[column.id]);
        const cell = document.createElement("div");
        cell.className = [
          "truncate px-3 sat-type-compact tabular-nums",
          formatted
            ? "text-[var(--sat-text-secondary)]"
            : "text-[var(--sat-text-faint)]",
        ].join(" ");
        cell.textContent = formatted || "—";
        inner.appendChild(cell);
        continue;
      }
      const isEditing =
        editingCell?.key === key && editingCell?.colId === column.id;
      const isIdentityCell =
        column.id === identityProperty && identityProperty !== "file.name";
      const cell = document.createElement("div");
      cell.dataset.listCell = column.id;
      cell.className = [
        "min-w-0 truncate px-3",
        isIdentityCell && "flex items-center gap-2",
      ]
        .filter(Boolean)
        .join(" ");
      const editor = current.editor;
      const handle = mountPropertyCell({
        value: row.cells[column.id],
        column,
        rowPath: row.path,
        editing: isEditing,
        onStartEdit: editor
          ? () => {
              editingCell = { key, colId: column.id };
              render();
            }
          : undefined,
        onCancelEdit: () => {
          if (editingCell?.key === key && editingCell.colId === column.id) {
            editingCell = null;
            render();
          }
        },
        onMutate: editor
          ? async (op) => {
              await editor.apply({
                propertyId: column.id,
                rowKeys: [key],
                edit: propertyEditFromOp(op),
              });
            }
          : undefined,
        valueOptions:
          isEditing && editor
            ? editor.options({
                propertyId: column.id,
                rowKey: key,
                currentValue: row.cells[column.id],
              })
            : undefined,
        className: "text-[var(--sat-text-secondary)]",
      });
      handles.push(handle);
      cell.appendChild(handle.element);
      if (isIdentityCell) {
        const stem = document.createElement("span");
        stem.className =
          "shrink-0 truncate sat-type-compact text-[var(--sat-text-faint)]";
        stem.textContent = stemOf(row.path);
        cell.appendChild(stem);
      }
      inner.appendChild(cell);
    }
    return {
      el,
      store,
      handles,
      editingKey: editingCell?.key ?? null,
      editingColId: editingCell?.colId ?? null,
      sourceRow: row,
    };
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
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;
    const identityProperty = current.identityProperty ?? "file.name";
    const listColumns = resolveListColumns(current.columns, identityProperty);
    const headerGridTemplate = listHeaderGridTemplate(listColumns);
    headerEl.style.gridTemplateColumns = headerGridTemplate;
    headerEl.style.columnGap = "0";
    const columnsKey = listColumns
      .map((column) => `${column.id}\u0000${column.name}`)
      .join("\u0001");
    if (columnsKey !== headerColumnsKey) {
      for (const button of headerButtons) button.destroy();
      headerButtons = [];
      headerEl.replaceChildren();
      headerColumnsKey = columnsKey;
      for (const column of listColumns) {
        const button = mountVanillaButton({
          type: "button",
          ariaLabel: `Sort by ${column.name}`,
          onClick: () =>
            current.onSortColumn?.(
              column.id,
              nextColumnSort(current.sort ?? [], column.id),
            ),
        });
        const label = document.createElement("span");
        label.className = "truncate";
        label.textContent = column.name;
        const arrowHost = document.createElement("span");
        arrowHost.className = "inline-flex shrink-0";
        button.element.append(label, arrowHost);
        headerEl.appendChild(button.element);
        headerButtons.push({
          element: button.element,
          arrowHost,
          destroy: () => button.destroy(),
        });
      }
    }
    const primarySort = current.sort?.[0];
    listColumns.forEach((column, index) => {
      const button = headerButtons[index]!;
      const isSorted = primarySort?.property === column.id;
      const direction = isSorted ? primarySort?.direction : undefined;
      button.element.className = [
        "h-8 w-full cursor-pointer justify-start gap-1 rounded-none px-3 font-medium text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        isSorted && "text-[var(--sat-text-primary)]",
      ]
        .filter(Boolean)
        .join(" ");
      if (direction) button.element.setAttribute("data-sort-direction", direction);
      else button.element.removeAttribute("data-sort-direction");
      button.arrowHost.replaceChildren();
      if (isSorted) {
        const arrow = createIconSvg(
          direction === "desc" ? "chevron-down" : "chevron-up",
          {
            size: 12,
            className: "shrink-0 text-[var(--sat-text-secondary)]",
          },
        );
        if (arrow) button.arrowHost.appendChild(arrow);
      }
    });

    listboxEl.style.height = `${virtualizer.getTotalSize()}px`;
    rowStore.dispose();
    rowStore = new DisposableStore();
    const items = virtualizer.getVirtualItems();
    const activeKeys = new Set<string>();
    for (const item of items) {
      const row = sparseMode ? current.sparseRows![item.index] : current.rows[item.index];
      if (!row) {
        const key = `placeholder:${item.index}`;
        activeKeys.add(key);
        let placeholder = rows.get(key);
        if (!placeholder || placeholder.sourceRow) {
          if (placeholder) teardownRow(placeholder);
          const el = document.createElement("div");
          el.setAttribute("role", "option");
          el.setAttribute("aria-busy", "true");
          el.setAttribute("aria-label", `Loading row ${item.index + 1}`);
          el.setAttribute("aria-selected", "false");
          el.dataset.listRowPlaceholder = String(item.index);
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
      if (mounted && !reuseEditing) {
        teardownRow(mounted);
        rows.delete(key);
        mounted = undefined;
      }
      if (!mounted) {
        mounted = buildRow(row, item, item.index);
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
    if (current.onVisibleRangeChange && items.length > 0) {
      const first = items[0]!.index;
      const last = items[items.length - 1]!.index;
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
      virtualizer.setOptions({
        ...virtualizer.options,
        count: rowCount(),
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
      for (const mounted of rows.values()) teardownRow(mounted);
      rows.clear();
      for (const button of headerButtons) button.destroy();
      headerButtons = [];
      root.remove();
    },
  };
}
