/**
 * Native Bases List row and group-header DOM builders (ADR-0151):
 * left-aligned, vertically centered cells, file icon titles, inline property
 * editors and pointer drag-to-group binding.
 */
import { createIconSvg } from "@workspace/icons";
import { DisposableStore } from "@workspace/utils/pure";
import { stemOf } from "@workspace/utils/pure";
import { openBasesNote } from "../../lib/noteActions";
import { propertyEditFromOp } from "../../lib/propertyEditorController";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import { rowKey } from "../../lib/rowIdentity";
import type { GroupDropHandler } from "../../lib/rowDrag";
import type {
  BaseCellValue,
  BaseColumn,
  BaseGroup,
  BaseRow,
} from "../../types";
import { formatListCell, listRowTitle } from "../ListBody.helpers";
import { attachRowDragPointer } from "./rowDragPointer";
import type { PointerDragController } from "./pointerDrag";
import {
  mountPropertyCell,
  type PropertyCellHandle,
} from "./propertyCell";

export interface MountedListRow {
  el: HTMLElement;
  store: DisposableStore;
  handles: PropertyCellHandle[];
  editingKey: string | null;
  editingColId: string | null;
  sourceRow?: BaseRow;
  sourceGroupId?: string;
}

export interface BuildListRowArgs {
  readonly row: BaseRow;
  readonly item: { readonly start: number; readonly size: number };
  readonly virtualIndex: number;
  readonly columns: BaseColumn[];
  readonly gridTemplate: string;
  readonly identityProperty: string;
  readonly editingKey: string | null;
  readonly editingColId: string | null;
  readonly editor?: Pick<PropertyEditorActions, "apply" | "options">;
  readonly rowDrag: PointerDragController;
  readonly root: HTMLElement;
  readonly scrollEl: HTMLElement;
  readonly portalContainer?: HTMLElement;
  readonly onDropToGroup?: GroupDropHandler;
  readonly groupValueById: (groupId: string) => BaseCellValue | null;
  readonly onOpenRow?: (row: BaseRow, event?: MouseEvent) => void;
  readonly onOpenPath?: (path: string, event?: MouseEvent) => void;
  readonly onStartEdit: (key: string, columnId: string) => void;
  readonly onCancelEdit: (key: string, columnId: string) => void;
}

export function buildListGroupHeader(group: BaseGroup): MountedListRow {
  const el = document.createElement("div");
  el.dataset.baseGroup = group.id;
  el.dataset.baseDropGroup = group.id;
  el.className =
    "absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)]/60 bg-[var(--sat-surface-3)] px-3 sat-type-label text-[var(--sat-text-primary)] data-[drop-target=true]:bg-[var(--sat-table-selection)] data-[drop-target=true]:outline data-[drop-target=true]:outline-1 data-[drop-target=true]:outline-[var(--sat-accent-primary)]";
  const label = document.createElement("span");
  label.className = "truncate";
  label.textContent = group.label || "(Empty)";
  const count = document.createElement("span");
  count.className = "tabular-nums text-[var(--sat-text-faint)]";
  count.textContent = String(group.count);
  el.append(label, count);
  return {
    el,
    store: new DisposableStore(),
    handles: [],
    editingKey: null,
    editingColId: null,
    sourceGroupId: group.id,
  };
}

export function buildListRow(args: BuildListRowArgs): MountedListRow {
  const {
    row,
    item,
    virtualIndex,
    columns,
    gridTemplate,
    identityProperty,
    editingKey,
    editingColId,
    editor,
    rowDrag,
    root,
    scrollEl,
    portalContainer,
    onDropToGroup,
    groupValueById,
    onOpenRow,
    onOpenPath,
    onStartEdit,
    onCancelEdit,
  } = args;
  const store = new DisposableStore();
  const handles: PropertyCellHandle[] = [];
  const key = rowKey(row);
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
  inner.style.gridTemplateColumns = gridTemplate;
  inner.style.columnGap = "0";
  el.appendChild(inner);

  const openRow = (event: MouseEvent) => {
    if (rowDrag.consumeClickSuppression()) return;
    if (onOpenRow) onOpenRow(row, event);
    else (onOpenPath ?? openBasesNote)(row.path, event);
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

  if (onDropToGroup && !row.is_folder) {
    store.add(
      attachRowDragPointer(el, () =>
        onDropToGroup
          ? {
              controller: rowDrag,
              root,
              scrollEl,
              rowId: key,
              label: listRowTitle(row, identityProperty),
              onDropGroup: (groupId) => {
                onDropToGroup(key, groupValueById(groupId));
              },
            }
          : null,
      ),
    );
  }

  for (const column of columns) {
    if (column.id === "file.name") {
      const cell = document.createElement("div");
      cell.className = "flex h-full min-w-0 items-center gap-2 px-3";
      const icon = createIconSvg("file-text", {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      if (icon) cell.appendChild(icon);
      const title = document.createElement("span");
      title.className = "truncate sat-type-compact text-[var(--sat-text-primary)]";
      title.textContent = listRowTitle(row, identityProperty);
      cell.appendChild(title);
      inner.appendChild(cell);
      continue;
    }
    if (column.id === "file.mtime" || column.id === "file.ctime") {
      const formatted = formatListCell(row.cells[column.id]);
      const cell = document.createElement("div");
      cell.className = [
        "flex h-full min-w-0 items-center truncate px-3 sat-type-compact tabular-nums",
        formatted
          ? "text-[var(--sat-text-secondary)]"
          : "text-[var(--sat-text-faint)]",
      ].join(" ");
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = formatted || "—";
      cell.appendChild(label);
      inner.appendChild(cell);
      continue;
    }
    const isEditing = editingKey === key && editingColId === column.id;
    const isIdentityCell =
      column.id === identityProperty && identityProperty !== "file.name";
    const cell = document.createElement("div");
    cell.dataset.listCell = column.id;
    cell.className = "flex h-full min-w-0 items-center gap-2 truncate px-3";
    const handle = mountPropertyCell({
      value: row.cells[column.id],
      column,
      rowPath: row.path,
      editing: isEditing,
      container: portalContainer,
      onStartEdit: editor ? () => onStartEdit(key, column.id) : undefined,
      onCancelEdit: () => onCancelEdit(key, column.id),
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
    editingKey,
    editingColId,
    sourceRow: row,
  };
}
