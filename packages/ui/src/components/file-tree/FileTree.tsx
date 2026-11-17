import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@workspace/ui/lib/utils";
import { useEffect, useRef } from "react";
import { TooltipProvider } from "../ui/tooltip";
import { FileTreeNode, TREE_ROW_HEIGHT } from "./FileTreeNode";
import type { FileNode, FileTreeProps } from "./types";

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 h-full">
      <svg
        width="32"
        height="32"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="text-[var(--sat-text-muted)]"
      >
        <path
          d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
      </svg>
      <p className="sat-type-compact text-[var(--sat-text-muted)] text-center leading-relaxed">
        No markdown files found.
        <br />
        Create a <code className="text-[var(--sat-text-muted)]">.md</code> file
        in your vault folder.
      </p>
    </div>
  );
}

export function FileTree<T extends FileNode = FileNode>({
  nodes,
  selectedIds,
  openFolders,
  cutIds,
  renamingId,
  renamingName,
  onSelect,
  onToggleExpand,
  onAuxClick,
  onContextMenu,
  onBackgroundContextMenu,
  onCommitEdit,
  onCancelEdit,
  onDragStart,
  className,
}: FileTreeProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: nodes.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => TREE_ROW_HEIGHT,
    overscan: 8,
    // Breathing room above the first row and below the last (scrolls with
    // the list — plain CSS padding would break virtualizer measurements).
    paddingStart: 8,
    paddingEnd: 8,
  });

  // Gate on the selected *id*, not its index. An expand shifts every later
  // row's index, which used to re-run `scrollToIndex` — a forced layout read
  // of the scroll element on the same frame as the insert. The row cannot
  // leave the viewport by shifting (align: "auto" handles the rest).
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const selectedId =
    selectedIds?.size === 1 ? (selectedIds.values().next().value ?? null) : null;

  useEffect(() => {
    if (selectedId === null) return;
    const index = nodesRef.current.findIndex(
      (node) => (node.id ?? node.path ?? "") === selectedId,
    );
    if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
  }, [selectedId, virtualizer]);

  return (
    <TooltipProvider delay={400}>
      <div
        ref={scrollRef}
        data-scroll-host="file-tree"
        className={cn(
          "flex-1 h-full overflow-y-auto overflow-x-hidden",
          className,
        )}
        onContextMenu={(e) => {
          if (!onBackgroundContextMenu) return;
          const target = e.target as HTMLElement;
          if (target.closest("[role='treeitem']")) return;
          e.preventDefault();
          onBackgroundContextMenu(e);
        }}
      >
        {nodes.length === 0 ? (
          <EmptyState />
        ) : (
          <div
            role="tree"
            aria-label="File tree"
            style={{ height: virtualizer.getTotalSize(), position: "relative" }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const node = nodes[vItem.index];
              const nodeId = node.id ?? node.path ?? "";
              const isFolder = node.isFolder ?? node.kind === "folder";
              const isOpen = openFolders
                ? isFolder && openFolders.has(nodeId)
                : (node.isOpen ?? false);
              const isCut = cutIds ? cutIds.has(nodeId) : (node.isCut ?? false);
              const isEditing = renamingId
                ? renamingId === nodeId
                : (node.isEditing ?? false);
              const displayNode =
                isEditing && renamingName
                  ? ({ ...node, name: renamingName, isEditing: true } as T)
                  : isEditing
                    ? ({ ...node, isEditing: true } as T)
                    : node;

              return (
                <FileTreeNode
                  key={nodeId}
                  node={displayNode}
                  isOpen={isOpen}
                  isSelected={selectedIds ? selectedIds.has(nodeId) : false}
                  isCut={isCut}
                  onFileClick={
                    onSelect as (node: FileNode, e: React.UIEvent) => void
                  }
                  onFolderToggle={
                    onToggleExpand as (node: FileNode, e: React.UIEvent) => void
                  }
                  onAuxClick={
                    onAuxClick as
                      | ((node: FileNode, e: React.MouseEvent) => void)
                      | undefined
                  }
                  onContextMenu={
                    onContextMenu as
                      | ((node: FileNode, e: React.MouseEvent) => void)
                      | undefined
                  }
                  onCommitEdit={
                    onCommitEdit as
                      | ((node: FileNode, newName: string) => void)
                      | undefined
                  }
                  onCancelEdit={
                    onCancelEdit as ((node: FileNode) => void) | undefined
                  }
                  onDragStart={
                    onDragStart as
                      | ((node: FileNode, e: React.PointerEvent) => void)
                      | undefined
                  }
                  start={vItem.start}
                />
              );
            })}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
