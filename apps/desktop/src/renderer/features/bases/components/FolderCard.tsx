import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { basename } from "@workspace/ui";
import { folderUriFor } from "@workspace/utils";
import { useFolderBaseActions } from "../hooks/useFolderBaseActions";
import { buildPreviewSlots, folderTileLabel } from "../lib/folderSlots";
import { formatCell } from "../lib/formatCell";
import { previewVersionFor } from "../lib/previewCache";
import type { BaseRow } from "../types";
import { FolderShape } from "./FolderShape";
import { NotePreview } from "./NotePreview";

const RATIO = "5 / 6";
const PREVIEW_WIDTH_RATIO = 0.8;

const PAPER_REST = [
  "translateY(0px) translateX(0px) rotate(0deg)",
  "translateY(-5px) translateX(-4px) rotate(-2.5deg)",
  "translateY(-9px) translateX(5px) rotate(2.5deg)",
] as const;

const PAPER_FAN = [
  "translateY(-10px) translateX(-2px) rotate(-1.5deg)",
  "translateY(-18px) translateX(-9px) rotate(-5deg)",
  "translateY(-22px) translateX(9px) rotate(4.5deg)",
] as const;

function mtimeForChild(path: string): string {
  return previewVersionFor({ path, cells: {}, group: null });
}

function BlankSheet() {
  return (
    <div
      data-folder-blank="true"
      className="flex h-full w-full flex-col justify-center gap-2 bg-[var(--sat-surface-3)] px-3 opacity-50"
    >
      <span className="h-1.5 w-3/4 rounded bg-[var(--sat-surface-1)]" />
      <span className="h-1.5 w-full rounded bg-[var(--sat-surface-1)]" />
      <span className="h-1.5 w-2/3 rounded bg-[var(--sat-surface-1)]" />
    </div>
  );
}

function FolderTile({ path }: { path: string | null }) {
  return (
    <div
      data-folder-folder-tile="true"
      className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--sat-surface-3)] p-2 text-[var(--sat-text-muted)]"
    >
      <Icon name="folder" className="size-5 shrink-0" />
      <span className="w-full truncate text-center sat-type-micro">
        {folderTileLabel(path)}
      </span>
    </div>
  );
}

export interface FolderCardProps {
  row: BaseRow;
  cardWidth: number;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (row: BaseRow, anchor: HTMLElement) => void;
  onRefresh: () => Promise<void>;
  isDropTarget?: boolean;
}

export function FolderCard({
  row,
  cardWidth,
  onOpen,
  onOpenMenu,
  onRefresh,
  isDropTarget = false,
}: FolderCardProps) {
  const { createNoteInFolder } = useFolderBaseActions(
    "",
    folderUriFor(row.path),
    onRefresh,
  );
  const label = formatCell(row.cells["file.name"]) || basename(row.path) || row.path;
  const previewChildren = row.preview_children ?? [];
  const childCount = row.child_count ?? previewChildren.length;
  const isEmpty = childCount === 0;
  const countLabel = isEmpty
    ? "Empty folder"
    : childCount === 1
      ? "1 item"
      : `${childCount} items`;

  const slots = buildPreviewSlots(previewChildren, childCount);
  const layers = slots.map((slot, index) => ({ slot, index })).reverse();
  const previewWidth = Math.max(80, Math.round(cardWidth * PREVIEW_WIDTH_RATIO));

  return (
    <div
      data-folder-card={row.path}
      data-drop-target={isDropTarget ? "true" : undefined}
      className="group relative h-full w-full"
      style={{ aspectRatio: RATIO }}
    >
      <Button
        type="button"
        variant="ghost"
        data-card-surface="true"
        aria-label={`${label}, ${countLabel}`}
        className="relative block h-full w-full gap-0 overflow-visible rounded-none border-0 bg-transparent p-0 text-left font-normal hover:bg-transparent focus-visible:ring-2 focus-visible:ring-[var(--sat-accent-primary)] dark:hover:bg-transparent"
        onClick={(event) => onOpen(row.path, event)}
      >
        <FolderShape
          isDropTarget={isDropTarget}
          pocketContent={
            <div className="flex h-full w-full flex-col justify-end px-3.5 pb-3 pr-16">
              <div className="line-clamp-1 sat-type-compact font-medium text-[var(--sat-text-primary)]">
                {label}
              </div>
              <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
                {isDropTarget ? (
                  <span
                    data-folder-drop-hint="true"
                    className="font-medium text-[var(--sat-accent-primary)]"
                  >
                    Move into folder
                  </span>
                ) : (
                  countLabel
                )}
              </div>
            </div>
          }
        >
          {layers.map(({ slot, index }) => {
            const previewPath =
              slot.kind === "blank" ? undefined : (slot.path ?? undefined);
            const slotKey = `${slot.kind}-${previewPath ?? index}`;
            const style = {
              "--paper-rest": PAPER_REST[index],
              "--paper-fan": PAPER_FAN[index],
              transitionDelay: `${index * 35}ms`,
              zIndex: 30 - index,
            } as CSSProperties;

            return (
              <div
                key={slotKey}
                data-folder-paper={index}
                data-folder-preview-path={previewPath}
                className={cn(
                  "absolute inset-x-[10%] bottom-[8%] top-[12%] overflow-hidden rounded-[var(--sat-radius-lg)] border bg-[var(--sat-surface-3)] [transform:var(--paper-rest)] transition-[transform,border-color] duration-200 ease-out motion-reduce:transition-none",
                  isDropTarget
                    ? "border-[var(--sat-accent-primary)] motion-safe:[transform:var(--paper-fan)]"
                    : "border-[var(--sat-layout-border)] motion-safe:group-hover:[transform:var(--paper-fan)]",
                )}
                style={style}
              >
                {slot.kind === "blank" ? (
                  <BlankSheet />
                ) : slot.kind === "folder" ? (
                  <FolderTile path={slot.path} />
                ) : (
                  <NotePreview
                    path={slot.path}
                    mtime={mtimeForChild(slot.path)}
                    cardWidth={previewWidth}
                  />
                )}
              </div>
            );
          })}
        </FolderShape>
      </Button>

      <div className="absolute bottom-2.5 right-2.5 z-40 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`New note in ${label}`}
          className="border-0 bg-transparent text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
          onClick={(event) => {
            event.stopPropagation();
            void createNoteInFolder().catch(() => undefined);
          }}
        >
          <Icon name="plus" className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${label}`}
          className="border-0 bg-transparent text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMenu(row, event.currentTarget);
          }}
        >
          <Icon name="dots" className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
