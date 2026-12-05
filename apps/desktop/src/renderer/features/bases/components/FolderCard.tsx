import {
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { basename } from "@workspace/ui";
import { useViewServices } from "@workspace/views";
import { createUntitledNoteInFolder } from "../hooks/useFolderBaseActions";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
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

const PAPER_DROP_FAN = [
  "translateY(-16px) translateX(-3px) rotate(-2deg)",
  "translateY(-26px) translateX(-12px) rotate(-6.5deg)",
  "translateY(-30px) translateX(12px) rotate(6deg)",
] as const;

const ACTION_PILL_CLASS =
  "size-6 rounded-full border border-[var(--sat-layout-border)] bg-[color-mix(in_srgb,var(--sat-surface-2)_90%,transparent)] text-[var(--sat-text-muted)] shadow-xs backdrop-blur-sm transition-[background-color,color,transform] duration-150 hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] motion-reduce:transition-none";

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
  onCreateNoteInFolder?: (folderPath: string) => void | Promise<void>;
  isDropTarget?: boolean;
  isArriving?: boolean;
  tabIndex?: number;
}

export function FolderCard({
  row,
  cardWidth,
  onOpen,
  onOpenMenu,
  onRefresh,
  onCreateNoteInFolder,
  isDropTarget = false,
  isArriving = false,
  tabIndex,
}: FolderCardProps) {
  const services = useViewServices();
  const [isPressed, setIsPressed] = useState(false);
  const externalDrop = useExternalFileDrop({
    folderPath: row.path,
    refresh: onRefresh,
  });
  const showDropTarget = isDropTarget || externalDrop.isDragOver;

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
  const cardHeight = Math.round((cardWidth * 6) / 5);

  const handleCreateNote = () => {
    if (onCreateNoteInFolder) {
      void Promise.resolve(onCreateNoteInFolder(row.path)).catch(() => undefined);
      return;
    }
    void createUntitledNoteInFolder(row.path, services, onRefresh).catch(
      () => undefined,
    );
  };

  return (
    <div
      data-folder-card={row.path}
      data-drop-target={isDropTarget ? "true" : undefined}
      data-external-drop-target={externalDrop.isDragOver ? "true" : undefined}
      className={cn(
        "group relative h-full w-full rounded-[var(--sat-radius-xl)] transition-shadow",
        externalDrop.isDragOver &&
          "ring-2 ring-[var(--sat-accent-primary)] ring-offset-2 ring-offset-[var(--sat-surface-1)]",
      )}
      style={{ aspectRatio: RATIO }}
      onDragEnter={(event) => {
        event.stopPropagation();
        externalDrop.handlers.onDragEnter(event);
      }}
      onDragOver={(event) => {
        event.stopPropagation();
        externalDrop.handlers.onDragOver(event);
      }}
      onDragLeave={(event) => {
        event.stopPropagation();
        externalDrop.handlers.onDragLeave(event);
      }}
      onDrop={(event) => {
        event.stopPropagation();
        externalDrop.handlers.onDrop(event);
      }}
    >
      <Button
        type="button"
        variant="ghost"
        data-card-surface="true"
        tabIndex={tabIndex}
        aria-label={`${label}, ${countLabel}`}
        className="relative block h-full w-full gap-0 overflow-visible rounded-none border-0 bg-transparent p-0 text-left font-normal hover:bg-transparent focus-visible:ring-1 focus-visible:ring-[color-mix(in_srgb,var(--sat-text-muted)_45%,transparent)] dark:hover:bg-transparent"
        onPointerDown={() => setIsPressed(true)}
        onPointerUp={() => setIsPressed(false)}
        onPointerLeave={() => setIsPressed(false)}
        onPointerCancel={() => setIsPressed(false)}
        onClick={(event) => onOpen(row.path, event)}
      >
        <FolderShape
          width={cardWidth}
          height={cardHeight}
          isDropTarget={showDropTarget}
          isPressed={isPressed}
          isArriving={isArriving}
          pocketContent={
            <div className="flex h-full w-full flex-col justify-end px-3.5 pb-3 pr-16">
              <div className="line-clamp-1 sat-type-compact font-medium text-[var(--sat-text-primary)]">
                {label}
              </div>
              <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
                {externalDrop.isDragOver ? (
                  <span
                    data-folder-drop-hint="true"
                    className="font-medium text-[var(--sat-accent-primary)]"
                  >
                    Drop files to import
                  </span>
                ) : isDropTarget ? (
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
              "--paper-fan": showDropTarget ? PAPER_DROP_FAN[index] : PAPER_FAN[index],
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
                  showDropTarget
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
          className={ACTION_PILL_CLASS}
          onClick={(event) => {
            event.stopPropagation();
            handleCreateNote();
          }}
        >
          <Icon name="plus" className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-entry-menu-trigger="true"
          aria-label={`Actions for ${label}`}
          className={ACTION_PILL_CLASS}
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
