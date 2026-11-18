import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { FlatTreeNode } from "../../features/vault";
import type { TabModel } from "../../features/tabs";
import type { UseVaultMutationsReturn } from "../../features/vault";
import type { UseVaultControllerReturn } from "../../features/vault";
import type { TabsState } from "../../features/tabs";
import type { LeafMode } from "@workspace/utils";

import { useWorkspace } from "./useWorkspace";

vi.mock("../../features/vault/hooks/useVaultMutations", () => ({
  useVaultMutations: vi.fn(),
}));
vi.mock("../../features/vault/hooks/useVaultController", () => ({
  useVaultController: vi.fn(),
}));
const tabState = vi.hoisted(() => ({
  activeTab: null as TabModel | null,
}));

vi.mock("../../features/tabs", () => ({
  useTabsStore: Object.assign(() => tabState.activeTab, { getState: vi.fn() }),
  selectActiveTab: () => tabState.activeTab,
}));
vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
}));

import { useVaultMutations } from "../../features/vault";
import { useVaultController } from "../../features/vault";
import { useTabsStore } from "../../features/tabs";
import { invoke } from "@workspace/platform";

interface EditorInterface {
  activeNote: { path: string; name: string } | null;
  activeNoteTab: TabModel | null;
  closeTab: (tabId: string, opts: { force: boolean }) => void;
}
type MockEditor = Omit<EditorInterface, "closeTab"> & {
  closeTab: Mock<(tabId: string, opts: { force: boolean }) => void>;
};

interface CapturedControllerOpts {
  editor: {
    loadNote: (note: {
      path: string;
      name: string;
      renameOnOpen?: boolean;
      viewType?: string;
      mode?: LeafMode;
    }) => void;
    closeNote: () => void;
  };
  onFileOpen: (node: FlatTreeNode, mode: LeafMode) => void;
  onPathsMoved: (sourcePaths: string[], destinationPath: string) => void;
}

function makeEditor(
  overrides: Partial<
    Pick<EditorInterface, "activeNote" | "activeNoteTab">
  > = {},
): MockEditor {
  return {
    activeNote: null,
    activeNoteTab: null,
    closeTab: vi.fn((_tabId: string, _opts: { force: boolean }) => {}),
    ...overrides,
  };
}

interface SetupOpts {
  vaultPath?: string | null;
  editor?: Partial<Pick<EditorInterface, "activeNote" | "activeNoteTab">>;
  pendingDeletePaths?: string[];
  tabs?: Record<string, unknown>;
}

function setup(opts: SetupOpts = {}) {
  const editor = makeEditor(opts.editor);
  tabState.activeTab =
    opts.editor?.activeNoteTab ??
    (opts.editor?.activeNote
      ? ({
          id: "tab-active",
          path: opts.editor.activeNote.path,
          title: opts.editor.activeNote.name,
          viewType: "markdown",
          isPinned: false,
          isDirty: false,
          createdAt: 0,
          lastAccessedAt: 0,
        } as TabModel)
      : null);

  vi.mocked(useVaultMutations).mockReturnValue({
    pendingDeletePaths: opts.pendingDeletePaths ?? [],
  } as unknown as UseVaultMutationsReturn);

  const handleConfirmDelete = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useVaultController).mockReturnValue({
    contextMenu: {},
    selection: {},
    handleConfirmDelete,
  } as unknown as UseVaultControllerReturn);

  const updateTabPaths = vi.fn();
  const closeTab = vi.fn();
  vi.mocked(useTabsStore.getState).mockReturnValue({
    tabs: opts.tabs ?? {},
    updateTabPaths,
    closeTab,
  } as unknown as TabsState);

  const refreshTree = vi.fn().mockResolvedValue(undefined);

  const openNote = vi.fn().mockResolvedValue(null);
  const { result } = renderHook(() =>
    useWorkspace({
      vaultPath: opts.vaultPath === undefined ? "/vault" : opts.vaultPath,
      treeNodes: [],
      visibleNodes: [],
      openFolder: vi.fn(),
      toggleFolder: vi.fn(),
      refreshTree,
      editor,
      openNote,
      mutations: { pendingDeletePaths: opts.pendingDeletePaths ?? [] } as unknown as UseVaultMutationsReturn,
    }),
  );

  const controllerOpts = vi.mocked(useVaultController).mock
    .calls[0][0] as unknown as CapturedControllerOpts;
  return {
    result,
    editor,
    handleConfirmDelete,
    updateTabPaths,
    closeTab,
    controllerOpts,
    refreshTree,
    openNote,
  };
}

const node = (path: string, name: string) =>
  ({ path, name }) as unknown as FlatTreeNode;

describe("useWorkspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("loadNote", () => {
    it("opens through the openNote dispatch with the note path", () => {
      const { openNote, controllerOpts } = setup();
      controllerOpts.editor.loadNote({ path: "a/b.md", name: "b" });
      expect(openNote).toHaveBeenCalledWith("a/b.md", {
        renameOnOpen: undefined,
        mode: undefined,
      });
    });

    it("forwards renameOnOpen to openNote (note creation)", () => {
      const { openNote, controllerOpts } = setup();
      controllerOpts.editor.loadNote({
        path: "a/b.md",
        name: "b",
        renameOnOpen: true,
      });
      expect(openNote).toHaveBeenCalledWith("a/b.md", {
        renameOnOpen: true,
        mode: undefined,
      });
    });
  });

  describe("renameNote", () => {
    it("refreshes the tree and repoints the tab on success, returning the new path", async () => {
      const { result, refreshTree, updateTabPaths } = setup();
      vi.mocked(invoke).mockResolvedValue({
        path: "renamed.md",
        name: "renamed",
        updated_files: ["other.md"],
      });

      const out = await result.current.renameNote(
        { id: "t1", path: "old.md" },
        "renamed",
      );

      expect(out).toEqual({ ok: true, path: "renamed.md" });
      expect(refreshTree).toHaveBeenCalledTimes(1);
      expect(updateTabPaths).toHaveBeenCalledWith([
        { from: "old.md", to: "renamed.md" },
      ]);
    });

    it("returns {ok:false} with the backend error and does not touch tabs or tree on failure", async () => {
      const { result, refreshTree, updateTabPaths } = setup();
      vi.mocked(invoke).mockRejectedValue(
        new Error("a note named 'old' already exists"),
      );

      const out = await result.current.renameNote(
        { id: "t1", path: "old.md" },
        "renamed",
      );

      expect(out).toEqual({
        ok: false,
        error: "a note named 'old' already exists",
      });
      expect(refreshTree).not.toHaveBeenCalled();
      expect(updateTabPaths).not.toHaveBeenCalled();
    });
  });

  describe("onFileOpen", () => {
    it("forwards the leaf mode resolved by the tree", async () => {
      const { openNote, controllerOpts } = setup();
      await controllerOpts.onFileOpen(node("x.md", "x"), "current");
      expect(openNote).toHaveBeenCalledWith("x.md", { mode: "current" });
      await controllerOpts.onFileOpen(node("x.md", "x"), "tab");
      expect(openNote).toHaveBeenCalledWith("x.md", { mode: "tab" });
      await controllerOpts.onFileOpen(node("x.md", "x"), "split");
      expect(openNote).toHaveBeenCalledWith("x.md", { mode: "split" });
    });
  });

  describe("closeNote", () => {
    it("no-ops when there is no active note tab", () => {
      const { editor, controllerOpts } = setup({
        editor: { activeNoteTab: null },
      });
      controllerOpts.editor.closeNote();
      expect(editor.closeTab).not.toHaveBeenCalled();
    });

    it("closes the active tab with force when present", () => {
      const activeNoteTab = {
        id: "tab-7",
        path: "x.md",
      } as unknown as TabModel;
      const { editor, controllerOpts } = setup({ editor: { activeNoteTab } });
      controllerOpts.editor.closeNote();
      expect(editor.closeTab).toHaveBeenCalledWith("tab-7", { force: true });
    });
  });

  describe("handlePathsMoved", () => {
    const tabs = {
      t1: { id: "t1", path: "src/a.md" },
      t2: { id: "t2", path: "src/b/c.md" },
      t3: { id: "t3", path: "other/d.md" },
    };

    it("repoints nested tab paths under the destination without changing ids", () => {
      const { controllerOpts, updateTabPaths } = setup({ tabs });
      controllerOpts.onPathsMoved(["src"], "moved");
      expect(updateTabPaths).toHaveBeenCalledWith([
        { from: "src/a.md", to: "moved/a.md" },
        { from: "src/b/c.md", to: "moved/b/c.md" },
      ]);
      // t3 has no source match, and updateTabPaths carries only from/to (ids survive)
      expect(updateTabPaths.mock.calls[0][0]).toHaveLength(2);
    });

    it("treats an empty destination as the vault root", () => {
      const { controllerOpts, updateTabPaths } = setup({ tabs });
      controllerOpts.onPathsMoved(["src"], "");
      expect(updateTabPaths).toHaveBeenCalledWith([
        { from: "src/a.md", to: "a.md" },
        { from: "src/b/c.md", to: "b/c.md" },
      ]);
    });

    it("matches an exact source path, not only a startsWith prefix", () => {
      const { controllerOpts, updateTabPaths } = setup({
        tabs: { t4: { id: "t4", path: "src" } },
      });
      controllerOpts.onPathsMoved(["src"], "moved");
      expect(updateTabPaths).toHaveBeenCalledWith([
        { from: "src", to: "moved/src" },
      ]);
    });

    it("repoints relative tab paths without a vault-root join", () => {
      const { controllerOpts, updateTabPaths } = setup({
        vaultPath: null,
        tabs,
      });
      controllerOpts.onPathsMoved(["src"], "moved");
      expect(updateTabPaths).toHaveBeenCalledWith([
        { from: "src/a.md", to: "moved/a.md" },
        { from: "src/b/c.md", to: "moved/b/c.md" },
      ]);
    });

    it("does not call updateTabPaths when no tab matches a source", () => {
      const { controllerOpts, updateTabPaths } = setup({ tabs });
      controllerOpts.onPathsMoved(["nowhere"], "moved");
      expect(updateTabPaths).not.toHaveBeenCalled();
    });
  });

  describe("handleConfirmDeleteWithTabs", () => {
    it("closes tabs by path match after confirming delete", async () => {
      const { result, closeTab, handleConfirmDelete } = setup({
        pendingDeletePaths: ["del/a.md", "del/b.md"],
        tabs: {
          t1: { id: "t1", path: "del/a.md" },
          t2: { id: "t2", path: "keep.md" },
          t3: { id: "t3", path: "del/b.md" },
        },
      });
      await result.current.handleConfirmDeleteWithTabs();
      expect(handleConfirmDelete).toHaveBeenCalledTimes(1);
      expect(closeTab).toHaveBeenCalledWith("t1", { force: true });
      expect(closeTab).toHaveBeenCalledWith("t3", { force: true });
      expect(closeTab).not.toHaveBeenCalledWith("t2", { force: true });
    });
  });
});
