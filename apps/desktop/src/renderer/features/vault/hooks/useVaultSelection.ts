import type { FileNode } from "@workspace/ui/components/file-tree";
import { useCallback, useMemo, useState } from "react";
import type { FlatTreeNode } from "../types";

export interface VaultSelectionApi {
  selectedIds: Set<string>;
  anchorId: string | null;
  focusedId: string | null;
  handleSelect: (
    node: FileNode,
    modifiers: {
      altKey?: boolean;
      shiftKey?: boolean;
    },
    visibleNodes: FlatTreeNode[],
  ) => void;
  setSelection: (ids: Set<string>) => void;
  selectOne: (id: string) => void;
  clearSelection: () => void;
  setFocusedId: (id: string) => void;
}

export function useVaultSelectionState(): VaultSelectionApi {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setAnchorId(null);
  }, []);

  const setSelection = useCallback((ids: Set<string>) => {
    setSelectedIds(new Set(ids));
  }, []);

  const selectOne = useCallback((id: string) => {
    // Reveal targets the already-selected row on every navigation; rewriting
    // the same set would re-render the shell for no change.
    setSelectedIds((prev) =>
      prev.size === 1 && prev.has(id) ? prev : new Set([id]),
    );
    setAnchorId((prev) => (prev === id ? prev : id));
    setFocusedId((prev) => (prev === id ? prev : id));
  }, []);

  const handleSelect = useCallback(
    (
      node: FileNode,
      modifiers: {
        altKey?: boolean;
        shiftKey?: boolean;
      },
      visibleNodes: FlatTreeNode[],
    ) => {
      // Alt/Shift are the tree's multi-select gestures; Mod is reserved for
      // opening a new tab (Obsidian parity).
      const isToggle = Boolean(modifiers.altKey);
      const isShift = Boolean(modifiers.shiftKey);
      const clickedId = node.id ?? node.path ?? "";
      let next: Set<string>;

      if (isShift && anchorId) {
        next = new Set();
        let start = -1;
        let end = -1;
        for (let i = 0; i < visibleNodes.length; i++) {
          const p = visibleNodes[i].path;
          if (p === anchorId) start = i;
          if (p === clickedId) end = i;
          if (start !== -1 && end !== -1) break;
        }
        if (start !== -1 && end !== -1) {
          const [lo, hi] = start < end ? [start, end] : [end, start];
          for (let i = lo; i <= hi; i++) next.add(visibleNodes[i].path);
        } else {
          next.add(clickedId);
        }
      } else if (isToggle) {
        next = new Set(selectedIds);
        if (next.has(clickedId)) next.delete(clickedId);
        else next.add(clickedId);
      } else {
        next = new Set([clickedId]);
        setAnchorId(clickedId);
      }

      setFocusedId(clickedId);
      setSelectedIds(next);
      if (!isShift && !isToggle) setAnchorId(clickedId);
    },
    [anchorId, selectedIds],
  );

  return useMemo(
    () => ({
      selectedIds,
      anchorId,
      focusedId,
      handleSelect,
      setSelection,
      selectOne,
      clearSelection,
      setFocusedId,
    }),
    [
      selectedIds,
      anchorId,
      focusedId,
      handleSelect,
      setSelection,
      selectOne,
      clearSelection,
      setFocusedId,
    ],
  );
}
