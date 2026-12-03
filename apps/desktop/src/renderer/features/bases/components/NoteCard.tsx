import type { MouseEvent as ReactMouseEvent } from "react";
import { Icon, resolveIcon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { basenameWithoutMd } from "@workspace/ui";
import { getViewServices, viewRegistry } from "@workspace/views";
import { formatCell } from "../lib/formatCell";
import type { BaseResult, BaseRow } from "../types";
import { NotePreview } from "./NotePreview";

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

function rowTitle(row: BaseRow): string {
  const formatted = formatCell(row.cells["file.name"]);
  return formatted || basenameWithoutMd(row.path) || row.path;
}

export interface NoteCardProps {
  row: BaseRow;
  columns: BaseResult["columns"];
  cardWidth: number;
  mtime: string;
  imageProperty?: string;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (row: BaseRow, anchor: HTMLElement) => void;
}

export function NoteCard({
  row,
  columns,
  cardWidth,
  mtime,
  imageProperty,
  onOpen,
  onOpenMenu,
}: NoteCardProps) {
  const title = rowTitle(row);
  const coverImageSrc = cardImageSrc(row, imageProperty);
  const viewType = viewRegistry.viewTypeForPath(row.path) ?? "markdown";
  const CardIcon = viewRegistry.get(viewType)?.icon ?? DEFAULT_NOTE_ICON;

  const extraCells = columns
    .filter(
      (column) =>
        column.id !== "file.name" &&
        column.id !== "file.mtime" &&
        column.id !== imageProperty,
    )
    .map((column) => ({
      id: column.id,
      name: column.name,
      value: formatCell(row.cells[column.id]),
    }))
    .filter((entry) => entry.value !== "")
    .slice(0, 2);

  return (
    <div
      data-note-card={row.path}
      className="group relative flex h-full w-full flex-col overflow-hidden rounded-[var(--sat-radius-xl)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-colors hover:border-[var(--sat-accent-primary)] focus-within:border-[var(--sat-accent-primary)]"
      style={{ aspectRatio: "5 / 6" }}
    >
      <Button
        type="button"
        variant="ghost"
        className="flex min-h-0 flex-1 flex-col items-stretch justify-stretch gap-0 rounded-none p-0 text-left font-normal hover:bg-transparent"
        onClick={(event) => onOpen(row.path, event)}
      >
        <div className="relative min-h-0 w-full flex-1 overflow-hidden bg-[var(--sat-surface-1)]">
          <NotePreview
            path={row.path}
            mtime={mtime}
            cardWidth={cardWidth}
            coverImageSrc={coverImageSrc}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[var(--sat-surface-1)]/80 to-transparent" />
        </div>

        <div className="flex shrink-0 flex-col gap-0.5 border-t border-[var(--sat-layout-border)]/60 bg-[var(--sat-surface-2)] px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <CardIcon
              className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
              size={14}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate sat-type-compact font-medium text-[var(--sat-text-primary)]">
              {title}
            </span>
          </div>

          {extraCells.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 pl-5">
              {extraCells.map((entry) => (
                <span
                  key={entry.id}
                  className="inline-flex min-w-0 max-w-full items-baseline gap-1"
                >
                  <span className="shrink-0 sat-type-micro text-[var(--sat-text-faint)]">
                    {entry.name}:
                  </span>
                  <span className="truncate sat-type-micro text-[var(--sat-text-muted)]">
                    {entry.value}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Actions for ${title}`}
        className="absolute right-1.5 top-1.5 z-10 size-6 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 text-[var(--sat-text-secondary)] opacity-0 shadow-sm backdrop-blur-sm transition-opacity hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] group-hover:opacity-100 group-focus-within:opacity-100"
        onClick={(event) => {
          event.stopPropagation();
          onOpenMenu(row, event.currentTarget);
        }}
      >
        <Icon name="dots" className="size-3.5" />
      </Button>
    </div>
  );
}
