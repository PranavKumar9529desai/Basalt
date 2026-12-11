import { cn } from "@workspace/ui/lib/utils";
import { type FC, memo, useMemo } from "react";
import {
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
  stemOf,
} from "@workspace/utils";
import {
  CalendarIcon,
  CanvasIcon,
  ChevronRight,
  DrawingIcon,
  FileIcon,
  FolderIcon,
  KanbanIcon,
} from "./icons";
import { InlineEditInput } from "./InlineEditInput";
import type { FileNode } from "./types";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

/** Pixels of indentation per depth level (Obsidian --nav-item-children-margin-start). */
const INDENT_PX = 12;

/** Fixed row height — must match the virtualizer's estimateSize.
    Obsidian nav rows: 13px text (19.5 line box) + 4px padding + 2px margin. */
export const TREE_ROW_HEIGHT = 26;

interface FileTreeNodeProps<T extends FileNode = FileNode> {
  node: T;
  isOpen: boolean;
  isSelected: boolean;
  isCut?: boolean;
  onFileClick: (node: T, e: React.UIEvent) => void;
  onFolderToggle: (node: T, e: React.UIEvent) => void;
  /** Middle-click on a file row: open in a new tab without selecting. */
  onAuxClick?: (node: T, e: React.MouseEvent) => void;
  onContextMenu?: (node: T, e: React.MouseEvent) => void;
  onCommitEdit?: (node: T, newName: string) => void;
  onCancelEdit?: (node: T) => void;
  /** Called on primary pointerdown over a file row (not folders). The caller
   *  decides whether the press becomes a drag (threshold) or stays a click. */
  onDragStart?: (node: T, e: React.PointerEvent) => void;
  /** Absolute offset from the virtualizer. A number, not a style object: a
   *  fresh object per render defeats `memo` for every row, so a folder expand
   *  re-rendered all ~40 visible rows twice instead of just the shifted ones. */
  start: number;
}

export const FileTreeNode: FC<FileTreeNodeProps> = memo(
  ({
    node,
    isOpen,
    isSelected,
    isCut: isCutProp,
    onFileClick,
    onFolderToggle,
    onAuxClick,
    onContextMenu,
    onCommitEdit,
    onCancelEdit,
    onDragStart,
    start,
  }) => {
    const rowStyle = useMemo<React.CSSProperties>(
      () => ({
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: TREE_ROW_HEIGHT,
        transform: `translateY(${start}px)`,
      }),
      [start],
    );
    const isFolder = node.isFolder ?? node.kind === "folder";
    const isCut = isCutProp ?? node.isCut ?? false;
    const isEditing = node.isEditing ?? false;
    const paddingLeft = node.depth * INDENT_PX + 12;

    const isDrawing =
      !isFolder && (node.leafKind === "drawing" || isDrawingPath(node.name));
    const isCanvas =
      !isFolder && (node.leafKind === "canvas" || isCanvasPath(node.name));
    const isKanban =
      !isFolder && (node.leafKind === "kanban" || isKanbanPath(node.name));
    const isCalendar =
      !isFolder && (node.leafKind === "calendar" || isCalendarPath(node.name));

    const leafKind = isFolder
      ? "folder"
      : isDrawing
        ? "drawing"
        : isCanvas
          ? "canvas"
          : isKanban
            ? "kanban"
            : isCalendar
              ? "calendar"
              : "markdown";

    const displayName = isFolder
      ? node.name
      : isDrawing ||
          isCanvas ||
          isKanban ||
          isCalendar ||
          isMarkdownPath(node.name)
        ? stemOf(node.name)
        : node.name;

    // Full path keeps a truncated label recoverable (VS Code parity,
    // `labelService.getUriLabel`).
    const label = node.path ?? displayName;

    const handleClick = (e: React.UIEvent) => {
      if (isEditing) return; // Don't navigate while editing
      e.stopPropagation();
      onFileClick(node, e);
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      if (isEditing) return;
      if (onContextMenu) {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(node, e);
      }
    };
    /** Arm a potential drag on primary press over a file row. Plain clicks
     *  stay clicks (the caller's threshold decides); only file rows drag. */
    const handlePointerDown = (e: React.PointerEvent) => {
      if (isEditing || isFolder) return;
      if (e.button !== 0) return;
      onDragStart?.(node, e);
    };

    return (
      <div style={rowStyle} className="px-2">
        <Tooltip disabled={isEditing}>
          <TooltipTrigger
            render={
              <div
                className={cn(
                  "group flex h-[24px] my-[1px] items-center w-full text-left sat-type-body cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)]",
                  // Avoid transform transitions causing subpixel antialiasing weirdness:
                  "transform-gpu transition-colors duration-75",
                  "rounded-[var(--sat-radius-md)] px-1.5",
                  isEditing
                    ? "bg-[var(--sat-surface-2)] font-normal"
                    : isSelected
                      ? "bg-[color-mix(in_srgb,var(--sat-accent-primary)_15%,var(--sat-surface-2))] text-[var(--sat-text-primary)] font-normal"
                      : "font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
                  isCut ? "opacity-60" : "",
                )}
                role="treeitem"
                aria-label={label}
                aria-selected={isSelected}
                aria-expanded={isFolder ? isOpen : undefined}
                data-leaf-kind={leafKind}
                onClick={handleClick}
                onAuxClick={(e) => {
                  if (e.button !== 1) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onAuxClick?.(node, e);
                }}
                onContextMenu={handleContextMenu}
                onPointerDown={handlePointerDown}
                onKeyDown={(e) => {
                  if (isEditing) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleClick(e);
                  }
                }}
                tabIndex={isEditing ? -1 : 0}
              />
            }
          >
            {/* Indentation guide lines */}
            <div
              className="relative flex h-full shrink-0"
              style={{ width: paddingLeft }}
            >
              {Array.from({ length: node.depth }).map((_, i) => (
                <div
                  key={i}
                  className="absolute top-0 bottom-0 w-px bg-[var(--sat-layout-border)] opacity-30"
                  style={{ left: `${i * INDENT_PX + 4 + INDENT_PX / 2}px` }}
                />
              ))}
            </div>

            {/* Chevron — only for folders, takes fixed width so files align.
                Obsidian's exact rule: `.collapse-icon svg { transition: transform
                100ms ease-in-out }`, rotating to 90deg when expanded. */}
            <span className="w-4 flex items-center justify-center shrink-0">
              {isFolder && (
                // eslint-disable-next-line basalt/no-raw-button-in-apps -- Virtualized-row adjunct: the 16px chevron is part of the row hit target, not a standalone control
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={
                    isOpen ? `Collapse ${displayName}` : `Expand ${displayName}`
                  }
                  data-folder-chevron=""
                  onClick={(e) => {
                    if (isEditing) return;
                    e.stopPropagation();
                    onFolderToggle(node, e);
                  }}
                  className="flex h-4 w-4 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                >
                  <ChevronRight
                    className={cn(
                      "transition-transform duration-100 ease-[ease-in-out]",
                      isOpen ? "rotate-90" : "",
                    )}
                  />
                </button>
              )}
            </span>

            {/* Icon */}
            <span className="mr-1.5 flex items-center shrink-0">
              {isFolder ? (
                <FolderIcon />
              ) : isDrawing ? (
                <DrawingIcon />
              ) : isCanvas ? (
                <CanvasIcon />
              ) : isKanban ? (
                <KanbanIcon />
              ) : isCalendar ? (
                <CalendarIcon />
              ) : (
                <FileIcon />
              )}
            </span>

            {/* Label or inline edit input */}
            {isEditing ? (
              <InlineEditInput
                node={node}
                onCommitEdit={onCommitEdit}
                onCancelEdit={onCancelEdit}
              />
            ) : (
              <span
                className={cn(
                  "truncate leading-6 antialiased",
                  isSelected ? "font-medium" : "font-normal",
                )}
              >
                {displayName}
              </span>
            )}
          </TooltipTrigger>
          {/* Full path tooltip — suppressed while renaming so it never
              covers the inline input. */}
          <TooltipContent side="right" sideOffset={8}>
            <span className="sat-type-compact">{label}</span>
          </TooltipContent>
        </Tooltip>
      </div>
    );
  },
);
