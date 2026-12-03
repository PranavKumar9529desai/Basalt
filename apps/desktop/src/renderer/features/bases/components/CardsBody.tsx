import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import { basename } from "@workspace/ui";
import { useNoteActions } from "../hooks/useNoteActions";
import { formatCell } from "../lib/formatCell";
import {
  previewVersionFor,
  subscribePreviewInvalidation,
} from "../lib/previewCache";
import type { BaseResult, BaseRow } from "../types";
import { NoteCard } from "./NoteCard";

const DEFAULT_CARD_WIDTH = 220;
const CARD_MIN_WIDTH = 140;
const CARD_MAX_WIDTH = 800;
const GRID_GAP = 14;
const GRID_PADDING = 16;
const DEFAULT_VIEWPORT_WIDTH = 800;
const DEFAULT_VIEWPORT_HEIGHT = 600;

interface CardMenuState {
  row: BaseRow;
  anchorEl: HTMLElement;
}

function FolderCardItem({
  row,
  onOpen,
}: {
  row: BaseRow;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
}) {
  const label = formatCell(row.cells["file.name"]) || basename(row.path) || row.path;
  return (
    <Button
      type="button"
      variant="ghost"
      data-folder-card={row.path}
      className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-[var(--sat-radius-xl)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3 text-center transition-colors hover:border-[var(--sat-accent-primary)] hover:bg-[var(--sat-surface-3)]"
      style={{ aspectRatio: "5 / 6" }}
      onClick={(event) => onOpen(row.path, event)}
    >
      <Icon
        name="folder"
        className="size-8 shrink-0 text-[var(--sat-text-muted)]"
      />
      <span className="w-full truncate sat-type-compact font-medium text-[var(--sat-text-primary)]">
        {label}
      </span>
    </Button>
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_VIEWPORT_WIDTH);
  const [menuState, setMenuState] = useState<CardMenuState | null>(null);
  const [, setInvalidationTick] = useState(0);

  useEffect(() => {
    return subscribePreviewInvalidation(() => {
      setInvalidationTick((prev) => prev + 1);
    });
  }, []);

  const targetCardWidth = Math.min(
    Math.max(cardSize ?? DEFAULT_CARD_WIDTH, CARD_MIN_WIDTH),
    CARD_MAX_WIDTH,
  );
  const innerWidth = Math.max(CARD_MIN_WIDTH, containerWidth - GRID_PADDING * 2);
  const columnCount = Math.max(
    1,
    Math.floor((innerWidth + GRID_GAP) / (targetCardWidth + GRID_GAP)),
  );
  const actualCardWidth = Math.max(
    CARD_MIN_WIDTH,
    (innerWidth - GRID_GAP * (columnCount - 1)) / columnCount,
  );
  const cardHeight = Math.round((actualCardWidth * 6) / 5);
  const rowStride = cardHeight + GRID_GAP;
  const rowCount = Math.ceil(rows.length / columnCount);

  const observeElementRect = useCallback(
    (
      instance: Virtualizer<HTMLDivElement, Element>,
      cb: (rect: { width: number; height: number }) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const emit = (width: number, height: number) => {
        if (width > 0) {
          setContainerWidth((prev) => (Math.abs(prev - width) >= 1 ? width : prev));
        }
        if (width <= 0 && height <= 0) {
          cb({ width: DEFAULT_VIEWPORT_WIDTH, height: DEFAULT_VIEWPORT_HEIGHT });
          return;
        }
        cb({
          width: Math.round(width || DEFAULT_VIEWPORT_WIDTH),
          height: Math.round(height || DEFAULT_VIEWPORT_HEIGHT),
        });
      };

      const initial = el.getBoundingClientRect();
      emit(initial.width || el.clientWidth, initial.height || el.clientHeight);

      if (typeof ResizeObserver === "undefined") return undefined;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        const box = entry?.contentRect;
        emit(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight);
      });
      observer.observe(el);
      return () => observer.disconnect();
    },
    [],
  );

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowStride,
    overscan: 2,
    paddingStart: GRID_PADDING,
    paddingEnd: GRID_PADDING,
    initialRect: { width: DEFAULT_VIEWPORT_WIDTH, height: DEFAULT_VIEWPORT_HEIGHT },
    observeElementRect,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowStride, rowCount]);

  const effectiveImageProperty = useMemo(
    () => (imageAspectRatio > 0 ? imageProperty : undefined),
    [imageAspectRatio, imageProperty],
  );

  const handleOpenMenu = useCallback((row: BaseRow, anchorEl: HTMLElement) => {
    setMenuState({ row, anchorEl });
  }, []);

  if (rows.length === 0) {
    return (
      <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
        No results.
      </div>
    );
  }

  return (
    <>
      <div ref={scrollRef} className="h-full w-full overflow-auto">
        <div
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const startIndex = virtualRow.index * columnCount;
            const slice = rows.slice(startIndex, startIndex + columnCount);
            return (
              <div
                key={virtualRow.key}
                className="absolute left-0 top-0 grid w-full"
                style={{
                  transform: `translateY(${virtualRow.start}px)`,
                  paddingInline: GRID_PADDING,
                  gap: GRID_GAP,
                  gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                }}
              >
                {slice.map((row) =>
                  row.is_folder ? (
                    <FolderCardItem
                      key={row.path}
                      row={row}
                      onOpen={openNote}
                    />
                  ) : (
                    <NoteCard
                      key={row.path}
                      row={row}
                      columns={columns}
                      cardWidth={actualCardWidth}
                      mtime={previewVersionFor(row)}
                      imageProperty={effectiveImageProperty}
                      onOpen={openNote}
                      onOpenMenu={handleOpenMenu}
                    />
                  ),
                )}
              </div>
            );
          })}
        </div>
      </div>

      <DropdownMenu
        open={menuState !== null}
        onOpenChange={(open) => {
          if (!open) setMenuState(null);
        }}
      >
        <DropdownMenuContent
          anchor={menuState?.anchorEl}
          align="end"
          sideOffset={4}
        >
          {menuState && (
            <>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "current");
                }}
              >
                <Icon name="file-text" className="size-3.5" />
                Open
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "tab");
                }}
              >
                <Icon name="link-new-tab" className="size-3.5" />
                Open in new tab
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "split");
                }}
              >
                <Icon name="square-split-horizontal" className="size-3.5" />
                Open to the right
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  void navigator.clipboard?.writeText(target);
                }}
              >
                <Icon name="copy" className="size-3.5" />
                Copy path
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
