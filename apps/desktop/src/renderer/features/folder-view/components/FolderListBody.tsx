/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized rows cannot host the row drag surface natively */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { useViewServices } from "@workspace/views";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { sparseIndexForPath } from "../lib/folderKeyNav";
import type { FolderViewEntry } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import { FolderEntryMenu, resolveEntryMenuAnchor, type FolderEntryMenuTarget } from "./FolderEntryMenuItems";

const ROW_HEIGHT = 32;

export interface FolderListBodyProps {
  entries: FolderViewEntry[];
  sparseItems?: readonly (FolderViewEntry | undefined)[];
  totalCount?: number;
  folderPath: string;
  onRefresh: () => Promise<void>;
  onReorder: (orderedPaths: string[]) => void;
  onMoveToFolder: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder: (sourcePaths: string[], targetFolderPath: string) => void;
  selectedPaths: string[];
  onExtendSelection: (path: string, fromPath?: string) => void;
  onOpenEntry: (entry: FolderViewEntry, event?: ReactMouseEvent) => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRename: (entry: FolderViewEntry) => void;
  onDelete: (entry: FolderViewEntry) => void;
  onDuplicate: (entry: FolderViewEntry) => void;
  onVisibleRangeChange?: (start: number, end: number) => void;
}

function formatDate(ms: number | null): string {
  if (ms == null) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(ms));
}

function formatSize(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

function metadataFor(entry: FolderViewEntry): string {
  if (entry.is_folder) {
    const count = entry.child_count ?? 0;
    return count === 1 ? "1 item" : `${count} items`;
  }
  if (entry.kind === "asset") return entry.size_bytes != null ? formatSize(entry.size_bytes) : "Asset";
  return formatDate(entry.modified_ms);
}

export function FolderListBody(props: FolderListBodyProps) {
  const { entries, folderPath, onRefresh, selectedPaths } = props;
  const services = useViewServices();
  const parentRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(null);

  const externalDrop = useExternalFileDrop({
    folderPath,
    refresh: onRefresh,
    onError: (m) => services.showNotice?.(m),
  });

  // Sparse window not yet fully loaded: manual reorder would persist a
  // partial order, so only folder-drop drags run in this mode.
  const hasSparseTotal =
    props.sparseItems !== undefined &&
    props.totalCount !== undefined &&
    props.totalCount > entries.length;

  const {
    orderedItems: ordered,
    itemsByPath,
    dragState,
    handleCardPointerDown,
  } = useGridCardDrag({
    items: entries,
    gridContainerRef: rowsRef,
    scrollContainerRef: parentRef,
    virtualLayout: {
      columnCount: 1,
      itemWidth: parentRef.current?.clientWidth || 100_000,
      itemHeight: ROW_HEIGHT,
      gap: 0,
      paddingInline: 0,
      paddingTop: ROW_HEIGHT,
    },
    fallbackWidth: parentRef.current?.clientWidth || 480,
    fallbackHeight: ROW_HEIGHT,
    allowReorder: !hasSparseTotal,
    onReorder: hasSparseTotal ? undefined : props.onReorder,
    onMoveToFolder: props.onMoveToFolder,
    onMoveSelectedToFolder: props.onMoveSelectedToFolder,
    selectedPaths,
    folderZoneAxis: "vertical",
  });

  const useSparse = hasSparseTotal;
  const virtualCount = useSparse ? props.totalCount! : ordered.length;

  const virtualizer = useVirtualizer({
    count: virtualCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 800, height: 400 },
  });

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!props.onVisibleRangeChange || virtualItems.length === 0) return;
    props.onVisibleRangeChange(virtualItems[0]!.index, virtualItems[virtualItems.length - 1]!.index);
  }, [props, virtualItems]);

  const orderedPaths = useMemo(() => ordered.map((e) => e.path), [ordered]);
  const cursor = useFolderCursor({
    orderedPaths,
    columnCount: 1,
    containerRef: parentRef,
    scrollToIndex: (index) => {
      // Cursor indices are dense; the sparse virtualizer is sized to
      // `totalCount`, so map through the sparse window when active.
      const virtualIndex = useSparse
        ? (orderedPaths[index]
            ? sparseIndexForPath(props.sparseItems ?? [], orderedPaths[index]!)
            : -1)
        : index;
      if (virtualIndex < 0) return;
      virtualizer.scrollToIndex(virtualIndex, { align: "auto" });
    },
    onActivate: (path) => {
      const entry = itemsByPath.get(path);
      if (entry) props.onOpenEntry(entry);
    },
    onExtendSelection: props.onExtendSelection,
    onOpenMenu: (path, anchor) => {
      const entry = itemsByPath.get(path);
      if (entry) setMenuState({ entry, anchor });
    },
  });

  if (entries.length === 0) {
    return (
      <div className="relative h-full w-full" {...externalDrop.handlers}>
        <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>
        {externalDrop.isDragOver && <ExternalDropOverlay label="Drop files into this folder" />}
      </div>
    );
  }

  const activeMenuEntry = menuState?.entry ?? null;

  return (
    <div className="relative h-full w-full">
      <div ref={parentRef} className="h-full overflow-auto" {...externalDrop.handlers}>
        <div
          ref={rowsRef}
          role="listbox"
          tabIndex={-1}
          aria-label="Folder contents"
          aria-multiselectable={selectedPaths.length > 0 ? true : undefined}
          className="relative"
          style={{ height: virtualizer.getTotalSize() }}
          onKeyDown={cursor.handleKeyDown}
          onFocusCapture={cursor.handleFocusCapture}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const entry = useSparse
              ? props.sparseItems?.[item.index]
              : ordered[item.index];
            if (!entry) {
              return useSparse ? (
                <div
                  key={item.key}
                  role="option"
                  aria-label="Loading item"
                  aria-selected={false}
                  aria-busy="true"
                  className="absolute left-0 top-0 w-full"
                  style={{
                    height: ROW_HEIGHT,
                    transform: `translateY(${item.start}px)`,
                  }}
                />
              ) : null;
            }
            const isMenuOpen = activeMenuEntry?.path === entry.path;
            const isSelected = selectedPaths.includes(entry.path);
            const isDragged = dragState?.sourcePath === entry.path;
            const isDropTarget =
              dragState !== null && entry.is_folder && dragState.dropTargetPath === entry.path;
            const iconName = entry.is_folder ? "folder" : entry.kind === "asset" ? "paperclip" : "file-text";
            return (
              <div
                key={item.key}
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                data-row-path={entry.path}
                data-row-kind={entry.kind}
                data-selected={isSelected ? "true" : undefined}
                data-dragging-row={isDragged ? "true" : undefined}
                data-drop-target={isDropTarget ? "true" : undefined}
                onPointerDown={(event) => handleCardPointerDown(entry, event)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const anchor = resolveEntryMenuAnchor(event.currentTarget);
                  setTimeout(() => setMenuState({ entry, anchor }), 0);
                }}
                className={cn("group absolute left-0 top-0 w-full transition-colors", isDragged && "opacity-25")}
                style={{ height: item.size, transform: `translateY(${item.start}px)` }}
              >
                <div
                  data-grid-card-key={entry.path}
                  className={cn(
                    "grid h-full w-full grid-cols-[minmax(0,1fr)_180px_28px] items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70",
                    isMenuOpen && "bg-[var(--sat-surface-3)]/70",
                    (isSelected || isDropTarget) &&
                      "bg-[var(--sat-table-selection)] ring-1 ring-inset ring-[var(--sat-table-focus-ring)]",
                  )}
                >
                  {/* oxlint-disable-next-line basalt/no-aria-pressed-on-button -- row selection, not a binary toggle */}
                  <Button
                    type="button"
                    variant="ghost"
                    data-card-surface="true"
                    tabIndex={cursor.tabIndexFor(entry.path, item.index)}
                    aria-pressed={isSelected}
                    onClick={(event) => props.onOpenEntry(entry, event)}
                    onAuxClick={(event) => { if (event.button === 1) props.onOpenEntry(entry, event); }}
                    className="flex h-full min-w-0 items-center gap-2 justify-start rounded-none px-3 text-left font-normal hover:bg-transparent"
                  >
                    <Icon name={iconName} size={14} className="shrink-0 text-[var(--sat-text-muted)]" />
                    <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">{entry.name}</span>
                  </Button>
                  <span className="truncate px-3 sat-type-compact tabular-nums text-[var(--sat-text-secondary)]">
                    {metadataFor(entry)}
                  </span>
                  <div className="flex items-center justify-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      data-entry-menu-trigger="true"
                      aria-label={`Actions for ${entry.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setMenuState({ entry, anchor: event.currentTarget });
                      }}
                      className={cn(
                        "text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:text-[var(--sat-text-primary)] group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
                        isMenuOpen && "opacity-100",
                      )}
                    >
                      <Icon name="dots" size={14} />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {externalDrop.isDragOver && <ExternalDropOverlay label="Drop files into this folder" />}
      <FolderEntryMenu
        target={menuState}
        folderRows={ordered.filter((item) => item.is_folder)}
        onClose={() => setMenuState(null)}
        openTarget={props.openTarget}
        onRenameRow={props.onRename}
        onDuplicateRow={props.onDuplicate}
        onMoveToFolder={props.onMoveToFolder}
        onDeleteRow={props.onDelete}
        side="bottom"
      />
    </div>
  );
}
