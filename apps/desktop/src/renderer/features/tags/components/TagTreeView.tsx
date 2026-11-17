import { useVirtualizer } from "@tanstack/react-virtual";
import { IconChevronRight, IconPin, IconTag } from "@tabler/icons-react";
import { useRef } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import type { FlatTagRow, TagTreeSortOrder } from "../lib/tagTree";
import type { TagRecord } from "../types";
import { TagRowContextMenu } from "./TagRowContextMenu";

interface TagTreeViewProps {
  rows: FlatTagRow[];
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
  onStartRename: (full: string) => void;
  onDelete: (full: string) => void;
  onColor: (full: string, color: string | null) => void;
  onTogglePinned: (full: string) => void;
  onBrowse: (full: string) => void;
  onSearch: (full: string) => void;
  sortOrder: TagTreeSortOrder;
}

/** Virtualized tag tree: group rows, tag leaves, inline rename. */
export function TagTreeView({
  rows,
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
  onStartRename,
  onDelete,
  onColor,
  onTogglePinned,
  onBrowse,
  onSearch,
}: TagTreeViewProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 8,
  });

  return (
    <div ref={parentRef} className="flex-1 overflow-auto px-3 py-2">
      {shownError ? (
        <p className="px-1 py-3 sat-type-compact text-[var(--sat-state-danger)]">
          {shownError}
        </p>
      ) : !hasTags ? (
        <div className="flex flex-col items-center justify-center gap-2 py-8 px-4">
          <p className="sat-type-compact text-[var(--sat-text-muted)] text-center">
            No tags yet. Tag a note with{" "}
            <code className="text-[var(--sat-text-secondary)]">#tag</code>.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <p className="px-1 py-3 sat-type-compact text-[var(--sat-text-muted)]">
          No matches for “{filter}”.
        </p>
      ) : (
        <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
          {rowVirtualizer.getVirtualItems().map((vItem) => {
            const row = rows[vItem.index];
            const { node, depth, collapsible, collapsed: isCollapsed } = row;
            const isRenaming = renamingTag === node.full;
            const record = records[node.full];
            const color = record?.color ?? undefined;
            const pinned = record?.pinned === true;
            const isLeaf = node.children.length === 0;
            return (
              <div
                key={node.full}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${vItem.start}px)`,
                }}
              >
                {isRenaming ? (
                  <div className="flex items-center h-[26px]">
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
                ) : (
                  <TagRowContextMenu
                    canRename={Boolean(node.entry)}
                    pinned={pinned}
                    onRename={() => onStartRename(node.full)}
                    onDelete={() => onDelete(node.full)}
                    onColor={(next) => onColor(node.full, next)}
                    onTogglePinned={() => onTogglePinned(node.full)}
                    onBrowse={() => onBrowse(node.full)}
                    onSearch={() => onSearch(node.full)}
                  >
                    <div
                      role="treeitem"
                      data-tag-key={node.full}
                      aria-expanded={collapsible ? !isCollapsed : undefined}
                      tabIndex={0}
                      onClick={() => {
                        if (collapsible) onToggleCollapse(node.full);
                        else if (node.entry) onBrowse(node.full);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          if (collapsible) onToggleCollapse(node.full);
                          else if (node.entry) onBrowse(node.full);
                        }
                        if (event.key === "ArrowRight" && collapsible && isCollapsed) {
                          onToggleCollapse(node.full);
                        }
                        if (event.key === "ArrowLeft" && collapsible && !isCollapsed) {
                          onToggleCollapse(node.full);
                        }
                      }}
                      title={node.entry ? `Browse notes tagged #${node.full}` : node.full}
                      style={{ paddingLeft: depth * 16 }}
                      className={cn(
                        "group flex items-center w-full h-[26px] gap-1 rounded-md px-1 text-left sat-type-body font-normal cursor-pointer select-none outline-hidden",
                        "transform-gpu transition-colors duration-75",
                        "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
                      )}
                    >
                      {collapsible ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={isCollapsed ? `Expand ${node.full}` : `Collapse ${node.full}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleCollapse(node.full);
                          }}
                          className="flex size-4 shrink-0 items-center justify-center rounded p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                        >
                          <IconChevronRight
                            size={13}
                            className={cn(
                              "transition-transform duration-100",
                              !isCollapsed && "rotate-90",
                            )}
                          />
                        </Button>
                      ) : (
                        <span
                          className="flex size-4 shrink-0 items-center justify-center"
                          style={{ color: color ?? "var(--sat-text-muted)" }}
                        >
                          <IconTag size={12} stroke={1.75} />
                        </span>
                      )}
                      <span
                        className="truncate"
                        style={{
                          color: color ?? (isLeaf ? "var(--sat-accent-primary)" : undefined),
                        }}
                      >
                        {isLeaf ? `#${node.leaf}` : node.leaf}
                      </span>
                      {pinned && (
                        <IconPin
                          size={11}
                          className="shrink-0 text-[var(--sat-text-muted)]"
                          aria-label="Pinned tag"
                        />
                      )}
                      <span className="ml-auto shrink-0 pl-2 sat-type-label tabular-nums text-[var(--sat-text-muted)]">
                        {node.count}
                      </span>
                    </div>
                  </TagRowContextMenu>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
