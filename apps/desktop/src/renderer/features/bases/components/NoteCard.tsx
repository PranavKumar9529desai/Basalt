import { createElement, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { resolveIcon } from "@workspace/ui/components/icons";
import { UnstyledButton } from "@workspace/ui/components/ui/button";
import { basenameWithoutMd } from "@workspace/ui";
import { getViewServices } from "@workspace/views";
import type { PropertyMutationOp } from "../lib/commands";
import { formatCell } from "../lib/formatCell";
import { identityTitle, rowKey } from "../lib/rowIdentity";
import { isEditableNotePath } from "../lib/table";
import type { PropertyEditorActions, PropertyEdit } from "../hooks/usePropertyEditor";
import type { BaseResult, BaseRow } from "../types";
import { formatListCell } from "./ListBody.helpers";
import { PropertyCell } from "./PropertyCell";

const DEFAULT_NOTE_ICON = resolveIcon("file-text")!;

function cardImageSrc(
  row: BaseRow,
  imageProperty: string | undefined,
): string | undefined {
  const cell = imageProperty ? row.cells[imageProperty] : undefined;
  if (!cell || cell.type !== "link" || !cell.path) return undefined;
  return (
    getViewServices()?.resolveAsset?.(cell.path) ??
    `asset://localhost/${cell.path}`
  );
}

function rowTitle(row: BaseRow, identityProperty: string): string {
  const fromIdentity = identityTitle(row, identityProperty);
  if (fromIdentity) return fromIdentity;
  const formatted = formatCell(row.cells["file.name"]);
  return formatted || basenameWithoutMd(row.path) || row.path;
}

export type NoteCardEditor = Pick<PropertyEditorActions, "apply" | "options">;

export function propertyEditFromOp(op: PropertyMutationOp): PropertyEdit {
  switch (op.op) {
    case "set":
      return { kind: "set", value: op.value };
    case "listAdd":
      return { kind: "add", value: op.item };
    case "listRemove":
      return { kind: "remove", value: op.item };
    case "clear":
      return { kind: "clear" };
  }
}

export interface NoteCardProps {
  row: BaseRow;
  columns: BaseResult["columns"];
  identityProperty?: string;
  imageProperty?: string;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  editor?: NoteCardEditor;
  tabIndex?: number;
}

export function NoteCard({
  row,
  columns,
  identityProperty = "file.name",
  imageProperty,
  onOpen,
  editor,
  tabIndex,
}: NoteCardProps) {
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const title = rowTitle(row, identityProperty);
  const coverImageSrc = cardImageSrc(row, imageProperty);
  const views = getViewServices()?.views;
  const viewType =
    row.leaf_kind ?? views?.viewTypeForPath(row.path) ?? "markdown";
  const cardIcon =
    resolveIcon(views?.get(viewType)?.glyph) ?? DEFAULT_NOTE_ICON;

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
      return hasVal || (Boolean(editor) && column.editable && isEditableNotePath(row.path));
    })
    .slice(0, 2);

  const hasMeta = modifiedLabel !== "" || extraColumns.length > 0;

  const metaContent = (
    <>
      {modifiedLabel !== "" && (
        <span className="sat-type-micro text-[var(--sat-text-muted)]">
          {modifiedLabel}
        </span>
      )}
      {extraColumns.length > 0 && (
        <div className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          {extraColumns.map((column) => (
            <span
              key={column.id}
              data-card-prop={column.id}
              className="inline-flex min-w-0 max-w-full items-center gap-1"
            >
              <span className="shrink-0 sat-type-micro text-[var(--sat-text-faint)]">
                {column.name}:
              </span>
              <PropertyCell
                value={row.cells[column.id]}
                column={column}
                rowPath={row.path}
                compact
                editing={editingColId === column.id}
                onStartEdit={
                  editor ? () => setEditingColId(column.id) : undefined
                }
                onCancelEdit={() => setEditingColId(null)}
                onMutate={
                  editor
                    ? async (op) => {
                        await editor.apply({
                          propertyId: column.id,
                          rowKeys: [rowKey(row)],
                          edit: propertyEditFromOp(op),
                        });
                      }
                    : undefined
                }
                valueOptions={
                  editingColId === column.id && editor
                    ? editor.options({
                        propertyId: column.id,
                        rowKey: rowKey(row),
                        currentValue: row.cells[column.id],
                      })
                    : undefined
                }
                onOpenPath={onOpen}
                className="sat-type-micro text-[var(--sat-text-muted)]"
              />
            </span>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div
      data-note-card={row.path}
      className="group relative flex h-full w-full flex-col rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-[transform,border-color,box-shadow,background-color] duration-150 ease-out hover:-translate-y-0.5 hover:border-[color-mix(in_oklch,var(--sat-text-primary)_18%,var(--sat-layout-border))] hover:shadow-sm focus-within:border-[color-mix(in_oklch,var(--sat-text-primary)_28%,var(--sat-layout-border))] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      style={{ aspectRatio: "5 / 6" }}
    >
      <UnstyledButton
        data-card-surface="true"
        tabIndex={tabIndex}
        className="flex min-h-0 flex-1 flex-col items-stretch justify-stretch overflow-hidden rounded-[var(--sat-radius-lg)] bg-transparent p-0 text-left font-normal focus-visible:ring-1 focus-visible:ring-[color-mix(in_oklch,var(--sat-text-muted)_45%,transparent)] focus-visible:ring-inset"
        onClick={(event) => onOpen(row.path, event)}
      >
        <span className="flex w-full shrink-0 items-start gap-1.5 px-3 pb-1 pt-2.5">
          {createElement(cardIcon, {
            className:
              "mt-0.5 size-3.5 shrink-0 text-[var(--sat-text-muted)]",
            size: 14,
            "aria-hidden": "true",
          })}
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 whitespace-normal sat-type-body font-bold leading-snug text-[var(--sat-text-primary)]">
              {title}
            </span>
            {identityProperty !== "file.name" && (
              <span className="block truncate sat-type-micro text-[var(--sat-text-muted)]">
                {basenameWithoutMd(row.path)}
              </span>
            )}
          </span>
        </span>

        {coverImageSrc && (
          <span
            data-note-card-cover="true"
            className="relative min-h-0 w-full flex-1 overflow-hidden"
          >
            <img
              src={coverImageSrc}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </span>
        )}
      </UnstyledButton>

      {hasMeta && coverImageSrc && (
        <div
          data-note-card-meta=""
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] flex flex-col gap-0.5 bg-gradient-to-t from-[var(--sat-surface-2)] via-[var(--sat-surface-2)]/85 to-transparent px-3 pb-2.5 pt-8 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
        >
          {metaContent}
        </div>
      )}

      {hasMeta && !coverImageSrc && (
        <div
          data-note-card-meta=""
          className="flex shrink-0 flex-col gap-0.5 px-3 pb-2.5 pt-1"
        >
          {metaContent}
        </div>
      )}
    </div>
  );
}
