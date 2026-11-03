import { Suspense, useCallback } from "react";
import { FileTreeSkeleton } from "@workspace/ui/components/file-tree";
import { ViewHeader } from "@workspace/ui/components/view-header";
import { copyPathsAs } from "../../features/vault";
import { useVaultTree, useVaultUiStore } from "../../shared";
import { FileExplorerToolbar } from "./FileExplorerToolbar";
import { FileTreeContainer } from "./FileTreeContainer";
/**
 * File explorer view — the left dock's registered view.
 * Self-contained: reads the workspace context instead of receiving
 * prop drills from the shell.
 */
export function FileExplorerView() {
  const { visibleNodes } = useVaultTree();
  const selection = useVaultUiStore((s) => s.selection);
  const vaultPath = useVaultUiStore((s) => s.vaultPath);

  // Obsidian parity: Ctrl/Cmd+C in the tree copies the selected nodes'
  // vault-relative paths to the OS clipboard.
  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.key.toLowerCase() !== "c") return;
      const selectedIds = selection?.selectedIds;
      if (!selectedIds) return;
      const selectedNodes = visibleNodes.filter((n) => selectedIds.has(n.path));
      if (selectedNodes.length === 0) return;
      e.preventDefault();
      void copyPathsAs(
        "path",
        selectedNodes.map((n) => ({ path: n.path, name: n.name })),
        vaultPath,
      );
    },
    [visibleNodes, selection, vaultPath],
  );

  return (
    <div
      onKeyDownCapture={handleTreeKeyDown}
      className="flex h-full min-h-0 flex-col"
    >
      {/* Obsidian `.nav-header`: no divider, centered controls, 8px gutters. */}
      <ViewHeader className="justify-center gap-2 px-2 text-[var(--sat-text-muted)]">
        <FileExplorerToolbar />
      </ViewHeader>
      <Suspense fallback={<FileTreeSkeleton />}>
        <FileTreeContainer />
      </Suspense>
    </div>
  );
}

export { FileExplorerToolbar };
