import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileNode } from "@workspace/ui/components/file-tree";

import { useVaultExplorerStore } from "../store/explorer";
import { useVaultController } from "./useVaultController";
import type { UseVaultControllerOptions } from "./useVaultController";
import { mouse, node, makeMutations } from "./testUtils";

function setup(opts: Partial<UseVaultControllerOptions> = {}) {
  useVaultExplorerStore.getState().resetExplorer();
  const mutations = opts.mutations ?? makeMutations();
  const editor = opts.editor ?? {
    selected: null,
    loadNote: vi.fn(),
    closeNote: vi.fn(),
  };
  const onFileOpen = vi.fn();
  const refreshTree = vi.fn().mockResolvedValue(undefined);
  const onPathsMoved = vi.fn(async () => {
    await refreshTree();
    return true;
  });
  const openFolder = vi.fn();
  const toggleFolder = vi.fn();
  const { result } = renderHook(() =>
    useVaultController({
      treeNodes: [],
      visibleNodes: [],
      vaultPath: "/vault",
      editor,
      mutations,
      openFolder,
      toggleFolder,
      refreshTree,
      onFileOpen,
      onPathsMoved,
      ...opts,
    }),
  );
  return {
    result,
    mutations,
    editor,
    onFileOpen,
    onPathsMoved,
    openFolder,
    toggleFolder,
    refreshTree,
  };
}

const A = node("a.md", "file", 0);
const B = node("b.md", "file", 1);
const FOLDER = node("dir", "folder", 0);

describe("useVaultController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("selection (via onTreeFileClick)", () => {
    it("opens in place on a plain click and in a new tab on Mod-click", () => {
      const { result, onFileOpen } = setup({ visibleNodes: [A] });
      act(() => result.current.onTreeFileClick(A, mouse()));
      act(() =>
        result.current.onTreeFileClick(A, mouse({ ctrlKey: true })),
      );
      expect(onFileOpen).toHaveBeenNthCalledWith(1, A, "current");
      expect(onFileOpen).toHaveBeenNthCalledWith(2, A, "tab");
    });

    it("keeps the selection unchanged on a Mod-click", () => {
      const { result } = setup({ visibleNodes: [A] });
      act(() => result.current.onTreeFileClick(A, mouse({ ctrlKey: true })));
      expect(result.current.selection.selectedIds.size).toBe(0);
    });

    it("falls back to editor.loadNote when no onFileOpen is provided", () => {
      const { result, editor } = setup({
        visibleNodes: [A],
        onFileOpen: undefined,
      });
      act(() => result.current.onTreeFileClick(A, mouse()));
      expect(editor.loadNote).toHaveBeenCalledWith({
        name: "a.md",
        path: "a.md",
      });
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
      const { result, onPathsMoved, refreshTree, mutations } = setup();
      act(() => result.current.contextMenu.openForNode(FOLDER, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForRoot(mouse()));
      await act(async () => result.current.onMenuPaste());
      expect(onPathsMoved).toHaveBeenCalledWith(["dir"], "");
      expect(mutations.movePaths).not.toHaveBeenCalled();
      expect(refreshTree).toHaveBeenCalledTimes(1);
      expect(result.current.cutIds.size).toBe(0);
    });

    it("keeps the clipboard when the move seam reports failure", async () => {
      const { result } = setup({
        onPathsMoved: vi.fn().mockResolvedValue(false),
      });
      act(() => result.current.contextMenu.openForNode(FOLDER, mouse(), false));
      act(() => result.current.onMenuCut());
      act(() => result.current.contextMenu.openForRoot(mouse()));
      await act(async () => result.current.onMenuPaste());
      expect(result.current.cutIds.has("dir")).toBe(true);
    });
  });

  describe("onMenuDelete", () => {
    it("requests deletion of the menu target node", () => {
      const { result, mutations } = setup();
      act(() => result.current.contextMenu.openForNode(B, mouse(), false));
      act(() => result.current.onMenuDelete());
      expect(mutations.requestDelete).toHaveBeenCalledWith("b.md", "b.md");
    });

    it("requests deletion of the whole selection when multi-selected", () => {
      const { result, mutations } = setup({ treeNodes: [A, B] });
      act(() =>
        result.current.selection.setSelection(new Set([A.path, B.path])),
      );
      act(() => result.current.contextMenu.openForNode(B, mouse(), false));
      act(() => result.current.onMenuDelete());
      expect(mutations.requestDeleteMany).toHaveBeenCalledWith([
        { path: "a.md", name: "a.md" },
        { path: "b.md", name: "b.md" },
      ]);
    });
  });

  describe("handleConfirmDelete", () => {
    it("refreshes and closes the editor note when the selected note was deleted", async () => {
      const { result, mutations, editor, refreshTree } = setup({
        editor: {
          selected: { path: "del/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
        mutations: makeMutations({
          confirmDelete: vi.fn().mockResolvedValue(true),
          pendingDeletePaths: ["del/a.md"],
        }),
      });
      await act(async () => result.current.handleConfirmDelete());
      expect(mutations.confirmDelete).toHaveBeenCalled();
      expect(refreshTree).toHaveBeenCalled();
      expect(editor.closeNote).toHaveBeenCalled();
    });

    it("skips refresh when deletion is cancelled", async () => {
      const { result, editor, refreshTree } = setup({
        editor: {
          selected: { path: "del/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
        mutations: makeMutations({
          confirmDelete: vi.fn().mockResolvedValue(false),
        }),
      });
      await act(async () => result.current.handleConfirmDelete());
      expect(refreshTree).not.toHaveBeenCalled();
      expect(editor.closeNote).not.toHaveBeenCalled();
    });
  });

  describe("handleDeleteFromCommands", () => {
    it("deletes the selection when one exists", () => {
      const { result, mutations } = setup({ treeNodes: [A, B] });
      act(() =>
        result.current.selection.setSelection(new Set([A.path, B.path])),
      );
      act(() => result.current.handleDeleteFromCommands());
      expect(mutations.requestDeleteMany).toHaveBeenCalled();
    });

    it("falls back to the editor-selected note when nothing is selected", () => {
      const { result, mutations } = setup({
        editor: {
          selected: { path: "del/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
      });
      act(() => result.current.handleDeleteFromCommands());
      expect(mutations.requestDelete).toHaveBeenCalledWith("del/a.md", "a");
    });
  });

  describe("createNoteInstant", () => {
    it("creates an untitled note under the selected note's parent, opens the folder, and loads it", async () => {
      const { result, mutations, openFolder, refreshTree, editor } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        editor: {
          selected: { path: "dir/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
        mutations: makeMutations({
          createUntitledNote: vi
            .fn()
            .mockResolvedValue({ path: "dir/new.md", name: "new" }),
        }),
      });
      await act(async () => result.current.createNoteInstant());
      expect(mutations.createUntitledNote).toHaveBeenCalledWith("dir");
      expect(openFolder).toHaveBeenCalledWith("dir");
      expect(editor.loadNote).toHaveBeenCalledWith({
        name: "new",
        path: "dir/new.md",
        renameOnOpen: true,
        mode: "tab",
      });
      expect(refreshTree).toHaveBeenCalled();
    });
  });
  describe("createKanbanInstant", () => {
    it("loads the fresh board with the kanban leaf type so it opens as a board", async () => {
      const { result, editor, refreshTree } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        editor: {
          selected: { path: "dir/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
        mutations: makeMutations({
          createUntitledKanban: vi
            .fn()
            .mockResolvedValue({ path: "dir/Untitled.md", name: "Untitled" }),
        }),
      });
      await act(async () => result.current.createKanbanInstant());
      expect(editor.loadNote).toHaveBeenCalledWith({
        name: "Untitled",
        path: "dir/Untitled.md",
        renameOnOpen: true,
        mode: "tab",
        viewType: "kanban",
      });
      expect(refreshTree).toHaveBeenCalled();
    });
  });

  describe("startFolderInline", () => {
    it("seeds a folder ghost under the selected note's parent", () => {
      const { result, mutations, openFolder } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
        editor: {
          selected: { path: "dir/a.md", name: "a" },
          loadNote: vi.fn(),
          closeNote: vi.fn(),
        },
      });
      act(() => result.current.startFolderInline());
      expect(mutations.createFolderInline).toHaveBeenCalledWith({
        parentPath: "dir",
        depth: 1,
      });
      expect(openFolder).toHaveBeenCalledWith("dir");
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
      const { result, mutations, openFolder, refreshTree } = setup({
        treeNodes: [node("dir/a.md", "file", 1)],
      });
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "renamed.md"),
      );
      expect(mutations.clearGhost).toHaveBeenCalled();
      expect(mutations.createNote).toHaveBeenCalledWith("renamed.md", "dir");
      expect(openFolder).toHaveBeenCalledWith("dir");
      expect(refreshTree).toHaveBeenCalled();
    });

    it("creates a folder when the name ends with a slash", async () => {
      const { result, mutations, openFolder } = setup({
        vaultPath: "/vault",
        treeNodes: [node("dir/a.md", "file", 1)],
        mutations: makeMutations({
          createFolder: vi.fn().mockResolvedValue("dir/newfolder"),
        }),
      });
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "newfolder/"),
      );
      expect(mutations.createFolder).toHaveBeenCalledWith("newfolder", "dir");
      expect(openFolder).toHaveBeenCalledWith("dir/newfolder");
    });

    it("supports nested relative names", async () => {
      const { result, mutations } = setup();
      await act(async () =>
        result.current.handleCommitEdit(fileNode("dir"), "sub/renamed.md"),
      );
      expect(mutations.createNote).toHaveBeenCalledWith(
        "renamed.md",
        "dir/sub",
      );
    });
  });

  describe("handleCancelEdit", () => {
    it("clears the ghost node", () => {
      const { result, mutations } = setup();
      act(() => result.current.handleCancelEdit());
      expect(mutations.clearGhost).toHaveBeenCalled();
    });
  });

  it("reveals a folder by opening it and selecting its id", () => {
    const folder = { ...FOLDER, path: "dir" };
    const { result, openFolder } = setup({ treeNodes: [folder] });
    act(() => result.current.selectNode("dir"));
    expect(openFolder).toHaveBeenCalledWith("dir");
    expect([...result.current.selection.selectedIds]).toEqual(["dir"]);
  });

  it("reveals a note by opening its folder, never the note path as a folder", () => {
    const note = node("dir/a.md", "file", 1);
    const { result, openFolder } = setup({ treeNodes: [note] });
    act(() => result.current.selectNode("dir/a.md"));
    expect(openFolder).toHaveBeenCalledWith("dir");
    expect(openFolder).not.toHaveBeenCalledWith("dir/a.md");
    expect([...result.current.selection.selectedIds]).toEqual(["dir/a.md"]);
  });

  describe("onTreeFolderToggle", () => {
    it("toggles the folder and selects it without opening a tab", () => {
      const { result, toggleFolder, onFileOpen } = setup();
      act(() => result.current.onTreeFolderToggle(FOLDER, mouse()));
      expect(toggleFolder).toHaveBeenCalledWith("dir");
      expect(result.current.selection.selectedIds.has("dir")).toBe(true);
      expect(onFileOpen).not.toHaveBeenCalled();
    });

    it("opens the folder in place on folder-name click and in a new tab on Mod-click without toggling", () => {
      const { result, toggleFolder, onFileOpen } = setup({
        visibleNodes: [FOLDER],
      });
      act(() => result.current.onTreeFileClick(FOLDER, mouse()));
      act(() =>
        result.current.onTreeFileClick(FOLDER, mouse({ ctrlKey: true })),
      );
      expect(onFileOpen).toHaveBeenNthCalledWith(1, FOLDER, "current");
      expect(onFileOpen).toHaveBeenNthCalledWith(2, FOLDER, "tab");
      expect(toggleFolder).not.toHaveBeenCalled();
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
