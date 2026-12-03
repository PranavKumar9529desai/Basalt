import type {
  Dispatch,
  MouseEvent as ReactMouseEvent,
  SetStateAction,
  UIEvent,
} from "react";
import { folderUriFor, leafModeForEvent, type LeafMode } from "@workspace/utils";
import type { FlatTreeNode } from "../types";
import type { VaultContextMenuApi } from "../hooks/useVaultContextMenu";
import type { VaultSelectionApi } from "../hooks/useVaultSelection";
import type { VaultNoteController } from "./types";

export interface TreeEventsDeps {
  editor: VaultNoteController;
  onFileOpen?: (node: FlatTreeNode, mode: LeafMode) => void;
  selection: VaultSelectionApi;
  visibleNodes: FlatTreeNode[];
  toggleFolder: (relPath: string) => void;
  contextMenu: VaultContextMenuApi;
  setFocusedNode: Dispatch<SetStateAction<FlatTreeNode | null>>;
}

export interface TreeEvents {
  onTreeFileClick: (node: FlatTreeNode, e: UIEvent) => void;
  onTreeFileAuxClick: (node: FlatTreeNode, e: ReactMouseEvent) => void;
  onTreeFolderToggle: (node: FlatTreeNode, e: UIEvent) => void;
  onTreeContextMenu: (node: FlatTreeNode, e: ReactMouseEvent) => void;
  onTreeBackgroundContextMenu: (e: ReactMouseEvent) => void;
}

/** Direct tree-row event handlers: click (Obsidian leaf modes), folder
 *  toggle, row + background context menus, middle-click new tab. */
export function createTreeEvents(deps: TreeEventsDeps): TreeEvents {
  const {
    editor,
    onFileOpen,
    selection,
    visibleNodes,
    toggleFolder,
    contextMenu,
    setFocusedNode,
  } = deps;

  const openNode = (node: FlatTreeNode, mode: LeafMode) => {
    if (onFileOpen) {
      onFileOpen(node, mode);
    } else {
      const targetPath =
        node.kind === "folder" ? folderUriFor(node.path) : node.path;
      void editor.loadNote({ name: node.name, path: targetPath });
    }
  };

  const onTreeFileClick = (node: FlatTreeNode, e: UIEvent) => {
    setFocusedNode(node);
    const event = e as ReactMouseEvent;
    const mode = leafModeForEvent(event as unknown as MouseEvent) ?? "current";
    // Mod-click opens a tab and deliberately does not touch the selection;
    // Alt/Shift are the multi-select gestures.
    if (mode === "current") {
      selection.handleSelect(
        {
          id: node.path,
          name: node.name,
          isFolder: node.kind === "folder",
          depth: node.depth,
        },
        {
          altKey: event.altKey,
          shiftKey: event.shiftKey,
        },
        visibleNodes,
      );
    }
    openNode(node, mode);
  };

  const onTreeFileAuxClick = (node: FlatTreeNode, e: ReactMouseEvent) => {
    if (e.button !== 1) return;
    e.preventDefault();
    setFocusedNode(node);
    openNode(node, "tab");
  };

  const onTreeFolderToggle = (node: FlatTreeNode, e: UIEvent) => {
    setFocusedNode(node);
    const event = e as ReactMouseEvent;
    selection.handleSelect(
      {
        id: node.path,
        name: node.name,
        isFolder: true,
        depth: node.depth,
      },
      {
        altKey: event.altKey,
        shiftKey: event.shiftKey,
      },
      visibleNodes,
    );
    toggleFolder(node.path);
  };

  const onTreeContextMenu = (node: FlatTreeNode, e: ReactMouseEvent) => {
    setFocusedNode(node);
    const isMultiSelect =
      selection.selectedIds.size > 1 && selection.selectedIds.has(node.path);
    if (!selection.selectedIds.has(node.path)) {
      selection.setSelection(new Set([node.path]));
    }
    selection.setFocusedId(node.path);
    contextMenu.openForNode(node, e, isMultiSelect);
  };

  const onTreeBackgroundContextMenu = (e: ReactMouseEvent) => {
    contextMenu.openForRoot(e);
  };

  return {
    onTreeFileClick,
    onTreeFileAuxClick,
    onTreeFolderToggle,
    onTreeContextMenu,
    onTreeBackgroundContextMenu,
  };
}
