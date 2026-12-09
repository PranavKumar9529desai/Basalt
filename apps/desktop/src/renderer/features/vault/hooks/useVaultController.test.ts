import { renderHook, act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { FileNode } from "@workspace/ui/components/file-tree";
import type { LeafMode } from "@workspace/utils";

import { useVaultExplorerStore } from "../store/explorer";
import { useVaultController } from "./useVaultController";
import type { CreateNoteResult, FlatTreeNode } from "../types";
import type { VaultNoteController } from "../lib/types";
import { mouse, node, makeMutations } from "./testUtils";

interface FakeWorld {
  openedFiles: Array<{ path: string; mode: LeafMode }>;
  loadedNotes: Array<{
    name: string;
    path: string;
    renameOnOpen?: boolean;
    mode?: LeafMode;
    viewType?: string;
  }>;
  closedNotes: Array<string | null>;
  openedFolders: string[];
  toggledFolders: string[];
  refreshCount: number;
  movedPaths: Array<{ sources: string[]; destination: string }>;
  directMoveCount: number;
  deleteRequests: Array<{ path: string; name: string }>;
  deleteManyRequests: Array<Array<{ path: string; name: string }>>;
  confirmDeleteCount: number;
  clearGhostCount: number;
  createdNotes: Array<{ name: string; parent?: string }>;
  createdFolders: Array<{ name: string; parent?: string }>;
  untitledNoteParents: Array<string | undefined>;
  untitledKanbanParents: Array<string | undefined>;
  folderInlineCreations: Array<{ parentPath: string; depth: number }>;
}

interface SetupOptions {
  visibleNodes?: FlatTreeNode[];
  treeNodes?: FlatTreeNode[];
  vaultPath?: string | null;
  selected?: { path: string; name: string } | null;
  omitOnFileOpen?: boolean;
  confirmDeleteResult?: boolean;
  pendingDeletePaths?: string[];
  untitledNoteResult?: CreateNoteResult | null;
  untitledKanbanResult?: CreateNoteResult | null;
  createFolderResult?: string | null;
  pathsMovedResult?: boolean;
}

function setup(opts: SetupOptions = {}) {
  useVaultExplorerStore.getState().resetExplorer();
  const world: FakeWorld = {
    openedFiles: [],
    loadedNotes: [],
    closedNotes: [],
    openedFolders: [],
    toggledFolders: [],
    refreshCount: 0,
    movedPaths: [],
    directMoveCount: 0,
    deleteRequests: [],
    deleteManyRequests: [],
    confirmDeleteCount: 0,
    clearGhostCount: 0,
    createdNotes: [],
    createdFolders: [],
    untitledNoteParents: [],
    untitledKanbanParents: [],
    folderInlineCreations: [],
  };

  const editor: VaultNoteController = {
    selected: opts.selected ?? null,
    loadNote: (note) => {
      world.loadedNotes.push({ ...note });
    },
    closeNote: () => {
      world.closedNotes.push(editor.selected?.path ?? null);
    },
  };

  const mutations = makeMutations({
    pendingDeletePaths: opts.pendingDeletePaths ?? [],
  });
  mutations.requestDelete = (path, name) => {
    world.deleteRequests.push({ path, name });
  };
  mutations.requestDeleteMany = (items) => {
    world.deleteManyRequests.push(items.map((item) => ({ ...item })));
  };
  mutations.confirmDelete = async () => {
    world.confirmDeleteCount += 1;
    return opts.confirmDeleteResult ?? true;
  };
  mutations.clearGhost = () => {
    world.clearGhostCount += 1;
  };
  mutations.createNote = async (name, parent) => {
    world.createdNotes.push({ name, parent });
    return null;
  };
  mutations.createFolder = async (name, parent) => {
    world.createdFolders.push({ name, parent });
    return opts.createFolderResult ?? null;
  };
  mutations.createUntitledNote = async (parent) => {
    world.untitledNoteParents.push(parent);
    return opts.untitledNoteResult ?? null;
  };
  mutations.createUntitledKanban = async (parent) => {
    world.untitledKanbanParents.push(parent);
    return opts.untitledKanbanResult ?? null;
  };
  mutations.createFolderInline = (inlineOpts) => {
    world.folderInlineCreations.push({
      parentPath: inlineOpts?.parentPath ?? "",
      depth: inlineOpts?.depth ?? 0,
    });
  };
  mutations.movePaths = async () => {
    world.directMoveCount += 1;
    return false;
  };

  const pathsMovedResult = opts.pathsMovedResult ?? true;
  const { result } = renderHook(() =>
    useVaultController({
      treeNodes: opts.treeNodes ?? [],
      visibleNodes: opts.visibleNodes ?? [],
      vaultPath: opts.vaultPath === undefined ? "/vault" : opts.vaultPath,
      editor,
      mutations,
      openFolder: (relPath) => {
        world.openedFolders.push(relPath);
      },
      toggleFolder: (relPath) => {
        world.toggledFolders.push(relPath);
      },
      refreshTree: async () => {
        world.refreshCount += 1;
      },
      ...(opts.omitOnFileOpen
        ? {}
        : {
            onFileOpen: (treeNode: FlatTreeNode, mode: LeafMode) => {
              world.openedFiles.push({ path: treeNode.path, mode });
            },
          }),
      onPathsMoved: async (sourcePaths, destinationRelPath) => {
        world.movedPaths.push({
          sources: [...sourcePaths],
          destination: destinationRelPath,
        });
        if (pathsMovedResult) world.refreshCount += 1;
        return pathsMovedResult;
      },
    }),
  );
  return { result, world, editor, mutations };
}

const A = node("a.md", "file", 0);
const B = node("b.md", "file", 1);
const FOLDER = node("dir", "folder", 0);

describe("useVaultController", () => {
  describe("selection (via onTreeFileClick)", () => {
    it("opens in place on a plain click and in a new tab on Mod-click", () => {
      const { result, world } = setup({ visibleNodes: [A] });
      act(() => result.current.onTreeFileClick(A, mouse()));
      act(() => result.current.onTreeFileClick(A, mouse({ ctrlKey: true })));
      expect(world.openedFiles).toEqual([
        { path: "a.md", mode: "current" },
        { path: "a.md", mode: "tab" },
      ]);
    });

    it("keeps the selection unchanged on a Mod-click", () => {
      const { result } = setup({ visibleNodes: [A] });
      act(() => result.current.onTreeFileClick(A, mouse({ ctrlKey: true })));
      expect(result.current.selection.selectedIds.size).toBe(0);
    });

    it("falls back to editor.loadNote when no onFileOpen is provided", () => {
      const { result, world } = setup({
        visibleNodes: [A],
        omitOnFileOpen: true,
      });
      act(() => result.current.onTreeFileClick(A, mouse()));
      expect(world.loadedNotes).toEqual([{ name: "a.md", path: "a.md" }]);
      expect(world.openedFiles).toEqual([]);
    });
  });

  describe("context menu", () => {
    it("onTreeContextMenu selects the node and opens its menu", () => {
      const { result } = setup({ visibleNodes: [B] });
      act(() => result.current.onTreeContextMenu(B, mouse()));
      expect(result.current.contextMenu.menuState.target?.node?.path).toBe(
        "b.md",
      );
      expect(result.current.selection.selectedIds.has("b.md")).toBe(true);
    });

    it("reports isMultiSelect when the node is part of a multi-selection", () => {
      const { result } = setup({ visibleNodes: [A, B] });
      act(() =>
        result.current.selection.setSelection(new Set([A.path, B.path])),
      );
      act(() => result.current.onTreeContextMenu(B, mouse()));
      expect(result.current.contextMenu.menuState.isMultiSelect).toBe(true);
    });

    it("onTreeBackgroundContextMenu opens the root menu", () => {
      const { result } = setup();
      act(() => result.current.onTreeBackgroundContextMenu(mouse()));
      expect(result.current.contextMenu.menuState.target?.kind).toBe("root");
    });
  });

  describe("clipboard / cut", () => {
    it("onMenuCut stages the menu target as a cut item and closes the menu", () => {
      const { result } = setup();
      act(() => result.current.contextMenu.openForNode(A, mouse(), false));
      act(() => result.current.onMenuCut());
      expect(result.current.cutIds.has("a.md")).toBe(true);
      expect(result.current.contextMenu.menuState.target).toBe(null);
    });
  });

  describe("canPasteToMenuTarget", () => {
    it("is false with no cut items", () => {
      const { result } = setup();
      expect(result.current.canPasteToMenuTarget).toBe(false);
    });

    it("is false when the menu target is a file", () => {
      const { result } = setup();
      act(() => result.current.contextMenu.openForNode(A, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForNode(B, mouse(), false));
      expect(result.current.canPasteToMenuTarget).toBe(false);
    });

    it("is true when cutting a folder and targeting the root", () => {
      const { result } = setup();
      act(() => result.current.contextMenu.openForNode(FOLDER, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForRoot(mouse()));
      expect(result.current.canPasteToMenuTarget).toBe(true);
    });
  });

  describe("onMenuPaste", () => {
    it("routes the move through onPathsMoved, clears clipboard, and refreshes once", async () => {
      const { result, world } = setup();
      act(() => result.current.contextMenu.openForNode(FOLDER, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForRoot(mouse()));
      await act(async () => result.current.onMenuPaste());
      expect(world.movedPaths).toEqual([{ sources: ["dir"], destination: "" }]);
      expect(world.directMoveCount).toBe(0);
      expect(world.refreshCount).toBe(1);
      expect(result.current.cutIds.size).toBe(0);
    });

    it("keeps the clipboard when the move seam reports failure", async () => {
      const { result, world } = setup({ pathsMovedResult: false });
      act(() => result.current.contextMenu.openForNode(FOLDER, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForRoot(mouse()));
      await act(async () => result.current.onMenuPaste());
      expect(world.movedPaths).toEqual([{ sources: ["dir"], destination: "" }]);
      expect(result.current.cutIds.has("dir")).toBe(true);
    });
  });

  describe("onMenuDelete", () => {
    it("requests deletion of the menu target node", () => {
      const { result, world } = setup();
      act(() => result.current.contextMenu.openForNode(B, mouse(), false));
      act(() => result.current.onMenuDelete());
      expect(world.deleteRequests).toEqual([{ path: "b.md", name: "b.md" }]);
      expect(world.deleteManyRequests).toEqual([]);
    });

    it("requests deletion of the whole selection when multi-selected", () => {
      const { result, world } = setup({ treeNodes: [A, B] });
      act(() =>
        result.current.selection.setSelection(new Set([A.path, B.path])),
      );
      act(() => result.current.contextMenu.openForNode(B, mouse(), false));
      act(() => result.current.onMenuDelete());
      expect(world.deleteManyRequests).toEqual([
        [
          { path: "a.md", name: "a.md" },
          { path: "b.md", name: "b.md" },
        ],
      ]);
      expect(world.deleteRequests).toEqual([]);
    });
  });

  describe("handleConfirmDelete", () => {
    it("refreshes and closes the editor note when the selected note was deleted", async () => {
      const { result, world } = setup({
        selected: { path: "del/a.md", name: "a" },
        confirmDeleteResult: true,
        pendingDeletePaths: ["del/a.md"],
      });
      await act(async () => result.current.handleConfirmDelete());
      expect(world.confirmDeleteCount).toBe(1);
      expect(world.refreshCount).toBe(1);
      expect(world.closedNotes).toEqual(["del/a.md"]);
    });

    it("skips refresh when deletion is cancelled", async () => {
      const { result, world } = setup({
        selected: { path: "del/a.md", name: "a" },
        confirmDeleteResult: false,
      });
      await act(async () => result.current.handleConfirmDelete());
      expect(world.confirmDeleteCount).toBe(1);
      expect(world.refreshCount).toBe(0);
      expect(world.closedNotes).toEqual([]);
    });
  });

  describe("handleDeleteFromCommands", () => {
    it("deletes the selection when one exists", () => {
      const { result, world } = setup({ treeNodes: [A, B] });
      act(() =>
        result.current.selection.setSelection(new Set([A.path, B.path])),
      );
      act(() => result.current.handleDeleteFromCommands());
      expect(world.deleteManyRequests).toEqual([
        [
          { path: "a.md", name: "a.md" },
          { path: "b.md", name: "b.md" },
        ],
      ]);
    });

    it("falls back to the editor-selected note when nothing is selected", () => {
      const { result, world } = setup({
        selected: { path: "del/a.md", name: "a" },
      });
      act(() => result.current.handleDeleteFromCommands());
      expect(world.deleteRequests).toEqual([{ path: "del/a.md", name: "a" }]);
    });
  });

  describe("createNoteInstant", () => {
    it("creates an untitled note under the selected note's parent, opens the folder, and loads it", async () => {
      const { result, world } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        selected: { path: "dir/a.md", name: "a" },
        untitledNoteResult: { path: "dir/new.md", name: "new" },
      });
      await act(async () => result.current.createNoteInstant());
      expect(world.untitledNoteParents).toEqual(["dir"]);
      expect(world.openedFolders).toEqual(["dir"]);
      expect(world.loadedNotes).toEqual([
        {
          name: "new",
          path: "dir/new.md",
          renameOnOpen: true,
          mode: "tab",
        },
      ]);
      expect(world.refreshCount).toBe(1);
    });
  });

  describe("createKanbanInstant", () => {
    it("loads the fresh board with the kanban leaf type so it opens as a board", async () => {
      const { result, world } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        selected: { path: "dir/a.md", name: "a" },
        untitledKanbanResult: { path: "dir/Untitled.md", name: "Untitled" },
      });
      await act(async () => result.current.createKanbanInstant());
      expect(world.untitledKanbanParents).toEqual(["dir"]);
      expect(world.loadedNotes).toEqual([
        {
          name: "Untitled",
          path: "dir/Untitled.md",
          renameOnOpen: true,
          mode: "tab",
          viewType: "kanban",
        },
      ]);
      expect(world.refreshCount).toBe(1);
    });
  });

  describe("startFolderInline", () => {
    it("seeds a folder ghost under the selected note's parent", () => {
      const { result, world } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        selected: { path: "dir/a.md", name: "a" },
      });
      act(() => result.current.startFolderInline());
      expect(world.folderInlineCreations).toEqual([
        { parentPath: "dir", depth: 1 },
      ]);
      expect(world.openedFolders).toEqual(["dir"]);
    });
  });

  describe("handleCommitEdit", () => {
    const fileNode = (parentPath: string): FileNode & { parentPath?: string } =>
      ({
        id: "x",
        name: "x",
        isFolder: false,
        depth: 0,
        parentPath,
      }) as unknown as FileNode & {
        parentPath?: string;
      };

    it("renames a file via createNote and opens its parent", async () => {
      const { result, world } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
      });
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "renamed.md"),
      );
      expect(world.clearGhostCount).toBe(1);
      expect(world.createdNotes).toEqual([{ name: "renamed.md", parent: "dir" }]);
      expect(world.openedFolders).toEqual(["dir"]);
      expect(world.refreshCount).toBe(1);
    });

    it("creates a folder when the name ends with a slash", async () => {
      const { result, world } = setup({
        vaultPath: "/vault",
        treeNodes: [node("dir/a.md", "file", 1)],
        createFolderResult: "dir/newfolder",
      });
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "newfolder/"),
      );
      expect(world.createdFolders).toEqual([
        { name: "newfolder", parent: "dir" },
      ]);
      expect(world.openedFolders).toEqual(["dir/newfolder"]);
    });

    it("supports nested relative names", async () => {
      const { result, world } = setup();
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "sub/renamed.md"),
      );
      expect(world.createdNotes).toEqual([
        { name: "renamed.md", parent: "dir/sub" },
      ]);
    });
  });

  describe("handleCancelEdit", () => {
    it("clears the ghost node", () => {
      const { result, world } = setup();
      act(() => result.current.handleCancelEdit());
      expect(world.clearGhostCount).toBe(1);
    });
  });

  it("reveals a folder by opening it and selecting its id", () => {
    const folder = { ...FOLDER, path: "dir" };
    const { result, world } = setup({ treeNodes: [folder] });
    act(() => result.current.selectNode("dir"));
    expect(world.openedFolders).toEqual(["dir"]);
    expect([...result.current.selection.selectedIds]).toEqual(["dir"]);
  });

  it("reveals a note by opening its folder, never the note path as a folder", () => {
    const note = node("dir/a.md", "file", 1);
    const { result, world } = setup({ treeNodes: [note] });
    act(() => result.current.selectNode("dir/a.md"));
    expect(world.openedFolders).toEqual(["dir"]);
    expect([...result.current.selection.selectedIds]).toEqual(["dir/a.md"]);
  });

  describe("onTreeFolderToggle", () => {
    it("toggles the folder and selects it without opening a tab", () => {
      const { result, world } = setup();
      act(() => result.current.onTreeFolderToggle(FOLDER, mouse()));
      expect(world.toggledFolders).toEqual(["dir"]);
      expect(result.current.selection.selectedIds.has("dir")).toBe(true);
      expect(world.openedFiles).toEqual([]);
    });

    it("opens the folder in place on folder-name click and in a new tab on Mod-click without toggling", () => {
      const { result, world } = setup({
        visibleNodes: [FOLDER],
      });
      act(() => result.current.onTreeFileClick(FOLDER, mouse()));
      act(() =>
        result.current.onTreeFileClick(FOLDER, mouse({ ctrlKey: true })),
      );
      expect(world.openedFiles).toEqual([
        { path: "dir", mode: "current" },
        { path: "dir", mode: "tab" },
      ]);
      expect(world.toggledFolders).toEqual([]);
    });
  });

  describe("isMultiSelectContextMenu", () => {
    it("reflects the context menu's multi-select flag", () => {
      const { result } = setup();
      act(() => result.current.contextMenu.openForNode(A, mouse(), true));
      expect(result.current.isMultiSelectContextMenu).toBe(true);
    });
  });
});
