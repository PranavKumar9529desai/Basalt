import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { FlatTreeNode } from "../../features/vault";
import type { TabModel } from "../../features/tabs";
import { useTabsStore } from "../../features/tabs";
import type { UseVaultMutationsReturn } from "../../features/vault";
import type { UseVaultControllerReturn } from "../../features/vault";
import type { LeafMode } from "@workspace/utils";

import { useWorkspace } from "./useWorkspace";

vi.mock("@workspace/views", () => ({
  viewRegistry: {
    viewTypeForPath: () => "markdown",
    getBySide: () => [],
    get: () => undefined,
    getAll: () => [],
    register: vi.fn(),
    unregister: vi.fn(),
  },
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
}));

vi.mock("../../features/vault/hooks/useVaultMutations", () => ({
  useVaultMutations: vi.fn(),
}));
vi.mock("../../features/vault/hooks/useVaultController", () => ({
  useVaultController: vi.fn(),
}));
vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

import { useVaultMutations } from "../../features/vault";
import { useVaultController } from "../../features/vault";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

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
  onPathsMoved: (
    sourcePaths: string[],
    destinationPath: string,
  ) => Promise<boolean>;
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
  tabs?: Array<{ path: string; title?: string }>;
  moveSucceeds?: boolean;
}

function setup(opts: SetupOpts = {}) {
  useTabsStore.getState().reset();
  const tabIds = (opts.tabs ?? []).map((tab) =>
    useTabsStore.getState().openTab(tab),
  );
  const editor = makeEditor(opts.editor);

  const movePaths = vi.fn().mockResolvedValue(opts.moveSucceeds ?? true);
  vi.mocked(useVaultMutations).mockReturnValue({
    pendingDeletePaths: opts.pendingDeletePaths ?? [],
    movePaths,
  } as unknown as UseVaultMutationsReturn);

  const handleConfirmDelete = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useVaultController).mockReturnValue({
    contextMenu: {},
    selection: {},
    handleConfirmDelete,
  } as unknown as UseVaultControllerReturn);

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
      mutations: {
        pendingDeletePaths: opts.pendingDeletePaths ?? [],
        movePaths,
      } as unknown as UseVaultMutationsReturn,
    }),
  );

  const controllerOpts = vi.mocked(useVaultController).mock
    .calls[0][0] as unknown as CapturedControllerOpts;
  return {
    result,
    editor,
    handleConfirmDelete,
    controllerOpts,
    refreshTree,
    openNote,
    movePaths,
    tabIds,
  };
}

function pathOf(id: string): string | undefined {
  return useTabsStore.getState().tabs[id]?.path;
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
    it("repoints the tab in place, refreshes the tree once, and returns the new path", async () => {
      const { result, refreshTree, tabIds } = setup({
        tabs: [{ path: "old.md" }],
      });
      vi.mocked(hostCall).mockResolvedValue({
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
      expect(pathOf(tabIds[0])).toBe("renamed.md");
      expect(useTabsStore.getState().tabs[tabIds[0]]?.title).toBe("renamed");
    });

    it("returns {ok:false} with the backend error and does not touch tabs or tree on failure", async () => {
      const { result, refreshTree, tabIds } = setup({
        tabs: [{ path: "old.md" }],
      });
      vi.mocked(hostCall).mockRejectedValue(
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
      expect(pathOf(tabIds[0])).toBe("old.md");
    });
  });

  describe("renameNode", () => {
    it("repoints every descendant from a folder rename's backend move list", async () => {
      const { result, refreshTree, tabIds } = setup({
        tabs: [
          { path: "src/a.md" },
          { path: "src/nested/b.md" },
          { path: "other/c.md" },
        ],
      });
      vi.mocked(hostCall).mockResolvedValue({
        path: "renamed-src",
        name: "renamed-src",
        updated_files: [],
        moved: [
          ["src/a.md", "renamed-src/a.md"],
          ["src/nested/b.md", "renamed-src/nested/b.md"],
        ],
      });

      const out = await result.current.renameNode(
        { path: "src", name: "src", isFolder: true },
        "renamed-src",
      );

      expect(out).toEqual({ ok: true, path: "renamed-src" });
      expect(pathOf(tabIds[0])).toBe("renamed-src/a.md");
      expect(pathOf(tabIds[1])).toBe("renamed-src/nested/b.md");
      expect(pathOf(tabIds[2])).toBe("other/c.md");
      expect(refreshTree).toHaveBeenCalledTimes(1);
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

    it("opens folder nodes with a folder:// URI", async () => {
      const { openNote, controllerOpts } = setup();
      const folderNode = {
        ...node("projects", "projects"),
        kind: "folder" as const,
      };
      await controllerOpts.onFileOpen(folderNode, "current");
      expect(openNote).toHaveBeenCalledWith("folder://projects", {
        mode: "current",
      });
      await controllerOpts.onFileOpen(folderNode, "tab");
      expect(openNote).toHaveBeenCalledWith("folder://projects", {
        mode: "tab",
      });
    });
  });

  describe("closeNote", () => {
    it("no-ops when there is no active note tab", () => {
      const { editor, controllerOpts } = setup({
        editor: { activeNoteTab: null },
      });
      useTabsStore.setState({ activePaneId: "pane-none" as never });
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
    it("repoints nested tab paths under the destination without changing ids", async () => {
      const { controllerOpts, movePaths, refreshTree, tabIds } = setup({
        tabs: [
          { path: "src/a.md" },
          { path: "src/b/c.md" },
          { path: "other/d.md" },
        ],
      });

      expect(await controllerOpts.onPathsMoved(["src"], "moved")).toBe(true);

      expect(movePaths).toHaveBeenCalledWith(["src"], "moved");
      expect(pathOf(tabIds[0])).toBe("moved/a.md");
      expect(pathOf(tabIds[1])).toBe("moved/b/c.md");
      expect(pathOf(tabIds[2])).toBe("other/d.md");
      expect(Object.keys(useTabsStore.getState().tabs)).toHaveLength(3);
      expect(refreshTree).toHaveBeenCalledTimes(1);
    });

    it("treats an empty destination as the vault root", async () => {
      const { controllerOpts, tabIds } = setup({
        tabs: [{ path: "src/a.md" }, { path: "src/b/c.md" }],
      });

      await controllerOpts.onPathsMoved(["src"], "");

      expect(pathOf(tabIds[0])).toBe("a.md");
      expect(pathOf(tabIds[1])).toBe("b/c.md");
    });

    it("matches an exact source path, not only a descendant prefix", async () => {
      const { controllerOpts, tabIds } = setup({ tabs: [{ path: "src" }] });

      await controllerOpts.onPathsMoved(["src"], "moved");

      expect(pathOf(tabIds[0])).toBe("moved/src");
    });

    it("repoints relative tab paths without a vault-root join", async () => {
      const { controllerOpts, tabIds } = setup({
        vaultPath: null,
        tabs: [{ path: "src/a.md" }],
      });

      await controllerOpts.onPathsMoved(["src"], "moved");

      expect(pathOf(tabIds[0])).toBe("moved/a.md");
    });

    it("leaves tab paths alone when the move fails", async () => {
      const { controllerOpts, refreshTree, tabIds } = setup({
        tabs: [{ path: "src/a.md" }],
        moveSucceeds: false,
      });

      expect(await controllerOpts.onPathsMoved(["src"], "moved")).toBe(false);

      expect(pathOf(tabIds[0])).toBe("src/a.md");
      expect(refreshTree).toHaveBeenCalledTimes(1);
    });
  });

  describe("handleConfirmDeleteWithTabs", () => {
    it("closes tabs by path match after confirming delete", async () => {
      const { result, handleConfirmDelete, tabIds } = setup({
        tabs: [{ path: "del/a.md" }, { path: "keep.md" }, { path: "del/b.md" }],
        pendingDeletePaths: ["del/a.md", "del/b.md"],
      });

      await result.current.handleConfirmDeleteWithTabs();

      expect(handleConfirmDelete).toHaveBeenCalledTimes(1);
      expect(useTabsStore.getState().tabs[tabIds[0]]).toBeUndefined();
      expect(useTabsStore.getState().tabs[tabIds[1]]).toBeDefined();
      expect(useTabsStore.getState().tabs[tabIds[2]]).toBeUndefined();
    });
  });
});
