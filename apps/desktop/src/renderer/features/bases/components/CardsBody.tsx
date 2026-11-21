import { Button } from "@workspace/ui/components/ui/button";
import type { BaseRow, BaseResult } from "../types";
import { useNoteActions } from "../hooks/useNoteActions";
import { formatCell } from "../lib/formatCell";

const CARD_MAX_WIDTH = 800;

function cardImageSrc(row: BaseRow, imageProperty: string | undefined): string | undefined {
  const cell = imageProperty ? row.cells[imageProperty] : undefined;
  if (!cell || cell.type !== "link" || !cell.path) return undefined;
  return `asset://localhost/${cell.path}`;
}

function CellRows({ row, columns }: { row: BaseRow; columns: BaseResult["columns"] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5">
      {columns.map((column) => (
        <span className="inline-flex items-baseline gap-1" key={column.id}>
          <span className="sat-type-micro text-[var(--sat-text-muted)]">{column.name}:</span>
          <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
            {formatCell(row.cells[column.id])}
          </span>
        </span>
      ))}
    </div>
  );
}

export function CardsBody({
  rows,
  columns,
  cardSize,
  imageProperty,
  imageAspectRatio,
}: {
  rows: BaseRow[];
  columns: BaseResult["columns"];
  cardSize?: number;
  imageProperty?: string;
  imageAspectRatio: number;
}) {
  const { openNote } = useNoteActions();
  const width = Math.min(Math.max(cardSize ?? 260, 100), CARD_MAX_WIDTH);
  if (rows.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>;
  }
  return (
    <div
      className="grid auto-rows-max gap-3 p-3"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${width}px, 1fr))` }}
    >
      {rows.map((row) => {
        const image = cardImageSrc(row, imageProperty);
        return (
          <Button
            key={row.path}
            type="button"
            variant="ghost"
            className="flex h-full flex-col justify-stretch gap-1.5 rounded-lg border border-[var(--sat-layout-border)] p-0"
            onClick={() => openNote(row.path)}
          >
            {image && imageAspectRatio > 0 ? (
              <div
                className="h-36 w-full shrink-0 overflow-hidden rounded-t-lg"
                style={{ aspectRatio: String(imageAspectRatio) }}
              >
                <img src={image} alt="" className="h-full w-full object-cover" />
              </div>
            ) : null}
            <CellRows row={row} columns={columns} />
          </Button>
        );
      })}
    </div>
  );
}

