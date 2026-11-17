import { useVirtualizer } from "@tanstack/react-virtual";
import {
  IconChevronRight,
  IconHash,
  IconListSearch,
  IconPin,
  IconTag,
} from "@tabler/icons-react";
import { useRef } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { FileTreeSkeleton } from "@workspace/ui/components/file-tree";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { TagNode, TagTreeSortOrder } from "../lib/tagTree";
import type { TagRecord } from "../types";
import { TagRowContextMenu } from "./TagRowContextMenu";

/** Pixels of indentation per level — matches the file tree's nav grammar. */
const INDENT_PX = 12;
const ROW_HEIGHT = 26;

export interface TagSectionRow {
  kind: "section";
  id: string;
  label: string;
  /** The pinned shelf folds; the plain section label does not. */
  foldable?: boolean;
  collapsed?: boolean;
}

export interface TagItemRow {
  kind: "tag";
  node: TagNode;
  depth: number;
  collapsible: boolean;
  collapsed: boolean;
  /** Lifted into the Pinned shelf: full-path label, no tree position. */
  pinned: boolean;
  /** A group scope lists the notes of its subtags too. */
  includeDescendants: boolean;
}

export type TagRow = TagSectionRow | TagItemRow;

interface TagTreeViewProps {
  rows: TagRow[];
  isLoading: boolean;
  hasTags: boolean;
  shownError: string | null;
  filter: string;
  records: Record<string, TagRecord>;
  renamingTag: string | null;
  renameValue: string;
  onRenameValueChange: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onToggleCollapse: (full: string) => void;
  onToggleSection: (id: string) => void;
  onStartRename: (full: string) => void;
  onDelete: (full: string) => void;
  onColor: (full: string, color: string | null) => void;
  onTogglePinned: (full: string) => void;
  onBrowse: (full: string, includeDescendants: boolean) => void;
  onSearch: (full: string) => void;
  onClearFilter: () => void;
  sortOrder: TagTreeSortOrder;
}

/**
 * Virtualized tag list: section shelves, tag rows, inline rename.
 *
 * A row is one 26px line with a single 20px leading slot — chevron for a group,
 * hash for a tag — so names align across depths with no dead gap. Group rows
 * fold; browsing their subtree is the row's explicit browse action.
 *
 * Counts read as subtree totals; a namespace with no directly-tagged notes
 * renders muted so "roll-up" and "real tag" counts are distinguishable.
 */
export function TagTreeView({
  rows,
  isLoading,
  hasTags,
  shownError,
  filter,
  records,
  renamingTag,
  renameValue,
  onRenameValueChange,
  onRenameCommit,
  onRenameCancel,
  onToggleCollapse,
  onToggleSection,
  onStartRename,
  onDelete,
  onColor,
  onTogglePinned,
  onBrowse,
  onSearch,
  onClearFilter,
}: TagTreeViewProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 8,
  });

  if (isLoading) {
    return (
      <div className="flex-1 overflow-hidden px-1 pt-1">
        <FileTreeSkeleton label="Loading tags…" />
      </div>
    );
  }

  if (shownError) {
    return (
      <p className="px-3 py-3 sat-type-compact text-[var(--sat-state-danger)]">
        {shownError}
      </p>
    );
  }

  if (!hasTags) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center">
        <IconTag
          size={22}
          stroke={1.5}
          className="text-[var(--sat-text-faint)]"
        />
        <p className="sat-type-compact font-medium text-[var(--sat-text-primary)]">
          No tags yet
        </p>
        <p className="max-w-44 sat-type-label leading-relaxed text-[var(--sat-text-muted)]">
          Tag a note with <code className="text-[var(--sat-text-secondary)]">#tag</code> to
          start a taxonomy.
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center">
        <p className="sat-type-compact text-[var(--sat-text-muted)]">
          No tags match “{filter}”.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onClearFilter}>
          Clear filter
        </Button>
      </div>
    );
  }

  return (
    <div ref={parentRef} className="flex-1 overflow-auto px-2 py-1.5">
      <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
        {rowVirtualizer.getVirtualItems().map((vItem) => {
          const row = rows[vItem.index];
          const transform = `translateY(${vItem.start}px)`;

          if (row.kind === "section") {
            const foldable = row.foldable === true;
            const collapsed = row.collapsed === true;
            return (
              <div
                key={row.id}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: ROW_HEIGHT,
                  transform,
                }}
                className={cn(
                  "flex items-center gap-1 px-1.5",
                  row.id !== "pinned" && "pt-2",
                )}
              >
                <span className="sat-type-label font-medium text-[var(--sat-text-faint)]">
                  {row.label}
                </span>
                {foldable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={collapsed ? "Expand pinned tags" : "Collapse pinned tags"}
                    aria-expanded={!collapsed}
                    onClick={() => onToggleSection(row.id)}
                    className="size-4 rounded p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                  >
                    <IconChevronRight
                      size={11}
                      className={cn(
                        "transition-transform duration-100",
                        !collapsed && "rotate-90",
                      )}
                    />
                  </Button>
                )}
              </div>
            );
          }

          const { node, depth, collapsible, collapsed: isCollapsed, pinned } = row;
          const isRenaming = renamingTag === node.full;
          const record = records[node.full];
          const color = record?.color ?? undefined;
          const isNamespace = (node.entry?.count ?? 0) === 0;
          if (isRenaming) {
            return (
              <div
                key={node.full}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: ROW_HEIGHT,
                  transform,
                }}
                className="flex items-center"
              >
                <Input
                  type="text"
                  value={renameValue}
                  onChange={(event) => onRenameValueChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") onRenameCommit();
                    if (event.key === "Escape") onRenameCancel();
                  }}
                  onBlur={onRenameCancel}
                  ref={(element) => element?.focus()}
                  aria-label="Rename tag"
                  className="h-6 w-full sat-type-compact px-1.5 py-0 bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] focus:border-[var(--sat-accent-primary)]"
                />
              </div>
            );
          }

          const browse = () => onBrowse(node.full, row.includeDescendants);
          // A group row is a fold, not a navigation target: a click collapses
          // what the user aimed at. Browsing stays an explicit action.
          const activate = () => {
            if (collapsible) onToggleCollapse(node.full);
            else browse();
          };

          return (
            <div
              key={`${pinned ? "pinned:" : ""}${node.full}`}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: ROW_HEIGHT,
                transform,
              }}
            >
              <TagRowContextMenu
                canRename={Boolean(node.entry)}
                pinned={pinned}
                onRename={() => onStartRename(node.full)}
                onDelete={() => onDelete(node.full)}
                onColor={(next) => onColor(node.full, next)}
                onTogglePinned={() => onTogglePinned(node.full)}
                onBrowse={browse}
                onSearch={() => onSearch(node.full)}
              >
                <div
                  role="treeitem"
                  data-tag-key={node.full}
                  data-pinned={pinned || undefined}
                  aria-expanded={collapsible ? !isCollapsed : undefined}
                  tabIndex={0}
                  onClick={activate}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      if (collapsible && (event.metaKey || event.ctrlKey)) browse();
                      else activate();
                    }
                    if (event.key === "ArrowRight" && collapsible && isCollapsed) {
                      onToggleCollapse(node.full);
                    }
                    if (event.key === "ArrowLeft" && collapsible && !isCollapsed) {
                      onToggleCollapse(node.full);
                    }
                  }}
                  className={cn(
                    "group flex h-[24px] my-[1px] w-full items-center rounded-[var(--sat-radius-md)] px-1.5 text-left cursor-pointer select-none outline-hidden",
                    "transform-gpu transition-colors duration-75",
                    "hover:bg-[var(--sat-surface-3)] focus-visible:bg-[var(--sat-surface-3)]",
                  )}
                >
                  <div
                    className="relative flex h-full shrink-0"
                    style={{ width: (pinned ? 0 : depth * INDENT_PX) + 4 }}
                  >
                    {!pinned &&
                      Array.from({ length: depth }).map((_, index) => (
                        <div
                          key={index}
                          className="absolute top-0 bottom-0 w-px bg-[var(--sat-layout-border)] opacity-40"
                          style={{ left: `${index * INDENT_PX + 4 + INDENT_PX / 2}px` }}
                        />
                      ))}
                  </div>

                  {/* One 20px leading slot: chevron for a group, hash for a
                      tag. Labels therefore start on the same x at every depth,
                      with no dead gap between the chevron and the name. */}
                  <span
                    className="flex size-5 shrink-0 items-center justify-center"
                    style={{ color: color ?? undefined }}
                  >
                    {collapsible ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={
                          isCollapsed ? `Expand ${node.full}` : `Collapse ${node.full}`
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          onToggleCollapse(node.full);
                        }}
                        className="size-5 rounded p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]"
                      >
                        <IconChevronRight
                          size={12}
                          className={cn(
                            "transition-transform duration-100",
                            !isCollapsed && "rotate-90",
                          )}
                        />
                      </Button>
                    ) : (
                      <IconHash
                        size={12}
                        stroke={2}
                        className={
                          color ? undefined : "text-[var(--sat-text-muted)]"
                        }
                      />
                    )}
                  </span>

                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span
                          className={cn(
                            "ml-0.5 min-w-0 flex-1 truncate sat-type-body",
                            collapsible && !pinned
                              ? "text-[var(--sat-text-secondary)] group-hover:text-[var(--sat-text-primary)]"
                              : "text-[var(--sat-text-primary)]",
                          )}
                          style={{ color }}
                        >
                          {pinned ? node.full : node.leaf}
                        </span>
                      }
                    />
                    <TooltipContent side="bottom">
                      {isNamespace
                        ? `${node.count} notes in #${node.full} and its subtags`
                        : `${node.count} ${node.count === 1 ? "note" : "notes"} tagged #${node.full}`}
                    </TooltipContent>
                  </Tooltip>

                  {collapsible && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Browse notes tagged ${node.full}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        browse();
                      }}
                      className="size-5 shrink-0 rounded p-0 text-[var(--sat-text-muted)] opacity-0 transition-opacity duration-75 hover:bg-transparent hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <IconListSearch size={12} stroke={1.75} />
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      pinned ? `Unpin tag ${node.full}` : `Pin tag ${node.full}`
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      onTogglePinned(node.full);
                    }}
                    className={cn(
                      "size-5 shrink-0 rounded p-0 text-[var(--sat-text-muted)] opacity-0 transition-opacity duration-75 hover:bg-transparent hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 group-hover:opacity-100",
                    )}
                  >
                    <IconPin size={11} stroke={1.75} />
                  </Button>

                  <span
                    className={cn(
                      "shrink-0 pl-1.5 sat-type-micro tabular-nums",
                      isNamespace
                        ? "text-[var(--sat-text-faint)]"
                        : "text-[var(--sat-text-muted)]",
                    )}
                  >
                    {node.count}
                  </span>
                </div>
              </TagRowContextMenu>
            </div>
          );
        })}
      </div>
    </div>
  );
}
