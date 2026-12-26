/**
 * Native Vanilla TS Bases note card (ADR-0151): type glyph, title, cover
 * image, compact metadata, and inline property editing with focus-preserving
 * updates across parent refreshes.
 */
import { createIconSvg, resolveIconName } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { basenameWithoutMd } from "@workspace/utils/pure";
import { formatCell } from "../../lib/formatCell";
import { basesServices } from "../../lib/basesHost";
import { identityTitle, rowKey } from "../../lib/rowIdentity";
import { isEditableNotePath } from "../../lib/table";
import { formatListCell } from "../ListBody.helpers";
import type {
  PropertyEditorActions,
  PropertyEdit,
} from "../../lib/propertyEditorController";
import { propertyEditFromOp } from "../../lib/propertyEditorController";
import type { BaseRow, BaseResult } from "../../types";
import { mountPropertyCell, type PropertyCellHandle } from "./propertyCell";

export type NoteCardEditor = Pick<PropertyEditorActions, "apply" | "options">;

export interface NativeNoteCardInput {
  readonly row: BaseRow;
  readonly columns: BaseResult["columns"];
  readonly identityProperty?: string;
  readonly imageProperty?: string;
  readonly onOpen: (path: string, event?: MouseEvent) => void;
  readonly editor?: NoteCardEditor;
  readonly portalContainer?: HTMLElement;
  readonly tabIndex?: number;
}

export interface NativeNoteCardHandle {
  readonly element: HTMLElement;
  update(next: NativeNoteCardInput): void;
  isEditing(): boolean;
  cancelEdit(): void;
  destroy(): void;
}

function cardImageSrc(
  row: BaseRow,
  imageProperty: string | undefined,
): string | undefined {
  const cell = imageProperty ? row.cells[imageProperty] : undefined;
  if (!cell || cell.type !== "link" || !cell.path) return undefined;
  return (
    basesServices()?.resolveAsset?.(cell.path) ??
    `asset://localhost/${cell.path}`
  );
}

function rowTitle(row: BaseRow, identityProperty: string): string {
  const fromIdentity = identityTitle(row, identityProperty);
  if (fromIdentity) return fromIdentity;
  const formatted = formatCell(row.cells["file.name"]);
  return formatted || basenameWithoutMd(row.path) || row.path;
}

export function mountNoteCard(
  initial: NativeNoteCardInput,
): NativeNoteCardHandle {
  let current = { ...initial };
  let editingColId: string | null = null;
  let disposed = false;
  let openButton: { destroy(): void } | null = null;
  let propHandles: PropertyCellHandle[] = [];

  const root = document.createElement("div");
  root.dataset.noteCard = initial.row.path;
  root.className =
    "group relative flex h-full w-full flex-col rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-[transform,border-color,box-shadow,background-color] duration-150 ease-out hover:-translate-y-0.5 hover:border-[color-mix(in_oklch,var(--sat-text-primary)_18%,var(--sat-layout-border))] hover:shadow-sm focus-within:border-[color-mix(in_oklch,var(--sat-text-primary)_28%,var(--sat-layout-border))] motion-reduce:transition-none motion-reduce:hover:translate-y-0";
  root.style.aspectRatio = "5 / 6";

  const renderMetaContent = (
    container: HTMLElement,
    modifiedLabel: string,
    extraColumns: BaseResult["columns"],
  ) => {
    for (const handle of propHandles) handle.destroy();
    propHandles = [];
    container.replaceChildren();
    if (modifiedLabel !== "") {
      const modified = document.createElement("span");
      modified.className = "sat-type-micro text-[var(--sat-text-muted)]";
      modified.textContent = modifiedLabel;
      container.appendChild(modified);
    }
    if (extraColumns.length === 0) return;
    const extra = document.createElement("div");
    extra.className =
      "pointer-events-auto flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1";
    for (const column of extraColumns) {
      const item = document.createElement("span");
      item.dataset.cardProp = column.id;
      item.className = "inline-flex min-w-0 max-w-full items-center gap-1";
      const label = document.createElement("span");
      label.className =
        "shrink-0 sat-type-micro text-[var(--sat-text-faint)]";
      label.textContent = `${column.name}:`;
      item.appendChild(label);
      const editing = editingColId === column.id;
      const handle = mountPropertyCell({
        value: current.row.cells[column.id],
        column,
        rowPath: current.row.path,
        compact: true,
        editing,
        container: current.portalContainer,
        onStartEdit: current.editor
          ? () => {
              editingColId = column.id;
              render();
            }
          : undefined,
        onCancelEdit: () => {
          if (editingColId === column.id) {
            editingColId = null;
            render();
          }
        },
        onMutate: current.editor
          ? async (op) => {
              if (!current.editor) return;
              await current.editor.apply({
                propertyId: column.id,
                rowKeys: [rowKey(current.row)],
                edit: propertyEditFromOp(op),
              });
            }
          : undefined,
        valueOptions:
          editing && current.editor
            ? current.editor.options({
                propertyId: column.id,
                rowKey: rowKey(current.row),
                currentValue: current.row.cells[column.id],
              })
            : undefined,
        onOpenPath: (path, event) => current.onOpen(path, event),
        className: "sat-type-micro text-[var(--sat-text-muted)]",
      });
      propHandles.push(handle);
      item.appendChild(handle.element);
      extra.appendChild(item);
    }
    container.appendChild(extra);
  };

  const render = () => {
    if (disposed) return;
    openButton?.destroy();
    openButton = null;
    for (const handle of propHandles) handle.destroy();
    propHandles = [];
    root.replaceChildren();

    const { row, columns, identityProperty = "file.name", imageProperty } =
      current;
    const title = rowTitle(row, identityProperty);
    const coverImageSrc = cardImageSrc(row, imageProperty);
    const views = basesServices()?.views;
    const viewType =
      row.leaf_kind ?? views?.viewTypeForPath(row.path) ?? "markdown";
    const glyph =
      resolveIconName(views?.get(viewType)?.glyph) ?? "file-text";
    const modifiedLabel = formatListCell(row.cells["file.mtime"]);
    const extraColumns = columns
      .filter(
        (column) =>
          column.id !== "file.name" &&
          column.id !== identityProperty &&
          column.id !== "file.mtime" &&
          column.id !== imageProperty,
      )
      .filter((column) => {
        const hasVal = formatCell(row.cells[column.id]) !== "";
        return (
          hasVal ||
          (Boolean(current.editor) &&
            column.editable &&
            isEditableNotePath(row.path))
        );
      })
      .slice(0, 2);
    const hasMeta = modifiedLabel !== "" || extraColumns.length > 0;

    const button = mountVanillaButton({
      type: "button",
      className:
        "flex min-h-0 flex-1 flex-col items-stretch justify-stretch overflow-hidden rounded-[var(--sat-radius-lg)] bg-transparent p-0 text-left font-normal focus-visible:ring-1 focus-visible:ring-[color-mix(in_oklch,var(--sat-text-muted)_45%,transparent)] focus-visible:ring-inset",
      attributes: {
        "data-card-surface": "true",
        ...(current.tabIndex !== undefined
          ? { tabindex: current.tabIndex }
          : {}),
      },
      onClick: (event) =>
        current.onOpen(row.path, event as MouseEvent | undefined),
    });
    openButton = button;

    const header = document.createElement("span");
    header.className =
      "flex w-full shrink-0 items-start gap-1.5 px-3 pb-1 pt-2.5";
    const icon = createIconSvg(glyph, {
      size: 14,
      className:
        "mt-0.5 size-3.5 shrink-0 text-[var(--sat-text-muted)]",
    });
    if (icon) header.appendChild(icon);
    const titleWrap = document.createElement("span");
    titleWrap.className = "min-w-0 flex-1";
    const titleEl = document.createElement("span");
    titleEl.className =
      "line-clamp-2 whitespace-normal sat-type-body font-bold leading-snug text-[var(--sat-text-primary)]";
    titleEl.textContent = title;
    titleWrap.appendChild(titleEl);
    if (identityProperty !== "file.name") {
      const pathEl = document.createElement("span");
      pathEl.className =
        "block truncate sat-type-micro text-[var(--sat-text-muted)]";
      pathEl.textContent = basenameWithoutMd(row.path);
      titleWrap.appendChild(pathEl);
    }
    header.appendChild(titleWrap);
    button.element.appendChild(header);

    if (coverImageSrc) {
      const cover = document.createElement("span");
      cover.dataset.noteCardCover = "true";
      cover.className =
        "relative min-h-0 w-full flex-1 overflow-hidden";
      const img = document.createElement("img");
      img.setAttribute("src", coverImageSrc);
      img.setAttribute("alt", "");
      img.setAttribute("loading", "lazy");
      img.className = "h-full w-full object-cover";
      cover.appendChild(img);
      button.element.appendChild(cover);
    }
    root.appendChild(button.element);

    if (hasMeta) {
      const meta = document.createElement("div");
      meta.dataset.noteCardMeta = "";
      if (coverImageSrc) {
        meta.className =
          "pointer-events-none absolute inset-x-0 bottom-0 z-[1] flex flex-col gap-0.5 bg-gradient-to-t from-[var(--sat-surface-2)] via-[var(--sat-surface-2)]/85 to-transparent px-3 pb-2.5 pt-8 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none";
      } else {
        meta.className = "flex shrink-0 flex-col gap-0.5 px-3 pb-2.5 pt-1";
      }
      renderMetaContent(meta, modifiedLabel, extraColumns);
      root.appendChild(meta);
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      current = { ...next };
      if (editingColId === null) render();
    },
    isEditing: () => editingColId !== null,
    cancelEdit() {
      if (disposed || editingColId === null) return;
      editingColId = null;
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      openButton?.destroy();
      openButton = null;
      for (const handle of propHandles) handle.destroy();
      propHandles = [];
      root.remove();
    },
  };
}

export type { PropertyEdit };
