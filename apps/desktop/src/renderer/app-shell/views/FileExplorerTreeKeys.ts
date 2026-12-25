/**
 * Keyboard navigation handler for `FileExplorerTree`.
 */
import type { FlatTreeNode } from "../../features/vault/types";
import type { RowEntry } from "./FileExplorerTreeRow";

export interface TreeKeyHandlerContext {
  getTotalCount: () => number;
  getSelectedCount: () => number;
  getOpenFolders: () => ReadonlySet<string>;
  findActiveIndex: () => number;
  entryAt: (index: number) => RowEntry | null;
  nodeForEntry: (entry: RowEntry) => FlatTreeNode;
  moveFocusToIndex: (index: number, event: KeyboardEvent) => void;
  onSelect: (node: FlatTreeNode, event: KeyboardEvent) => void;
  onToggleExpand: (node: FlatTreeNode, event: KeyboardEvent) => void;
  onRenameRequest?: (node: FlatTreeNode) => void;
  onCopySelection?: () => void;
}

export function handleFileExplorerTreeKeyDown(
  event: KeyboardEvent,
  ctx: TreeKeyHandlerContext,
): void {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  ) {
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
    if (ctx.getSelectedCount() > 0 && ctx.onCopySelection) {
      event.preventDefault();
      ctx.onCopySelection();
    }
    return;
  }

  const count = ctx.getTotalCount();
  if (count === 0) return;
  const currentIdx = ctx.findActiveIndex();

  if (event.key === "ArrowDown") {
    event.preventDefault();
    ctx.moveFocusToIndex(
      currentIdx < 0 ? 0 : Math.min(currentIdx + 1, count - 1),
      event,
    );
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    ctx.moveFocusToIndex(currentIdx <= 0 ? 0 : currentIdx - 1, event);
    return;
  }
  if (event.key === "Home") {
    event.preventDefault();
    ctx.moveFocusToIndex(0, event);
    return;
  }
  if (event.key === "End") {
    event.preventDefault();
    ctx.moveFocusToIndex(count - 1, event);
    return;
  }
  if (currentIdx < 0) return;
  const entry = ctx.entryAt(currentIdx);
  if (!entry || entry.kind === "ghost") return;

  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    ctx.onSelect(ctx.nodeForEntry(entry), event);
    return;
  }
  if (event.key === "F2") {
    event.preventDefault();
    ctx.onRenameRequest?.(ctx.nodeForEntry(entry));
    return;
  }
  if (event.key === "ArrowRight" && entry.isFolder) {
    event.preventDefault();
    if (!ctx.getOpenFolders().has(entry.path)) {
      ctx.onToggleExpand(ctx.nodeForEntry(entry), event);
    } else {
      const nextEntry = ctx.entryAt(currentIdx + 1);
      if (nextEntry && nextEntry.depth > entry.depth) {
        ctx.moveFocusToIndex(currentIdx + 1, event);
      }
    }
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    if (entry.isFolder && ctx.getOpenFolders().has(entry.path)) {
      ctx.onToggleExpand(ctx.nodeForEntry(entry), event);
    } else if (entry.depth > 0) {
      for (let i = currentIdx - 1; i >= 0; i -= 1) {
        const candidate = ctx.entryAt(i);
        if (candidate && candidate.isFolder && candidate.depth < entry.depth) {
          ctx.moveFocusToIndex(i, event);
          break;
        }
      }
    }
  }
}
