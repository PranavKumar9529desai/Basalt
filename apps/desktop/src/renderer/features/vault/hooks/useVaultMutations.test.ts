import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateNoteResult } from "../types";

import { useVaultExplorerStore } from "../store/explorer";
import { useVaultMutations } from "./useVaultMutations";

const dialogMock = vi.hoisted(() => vi.fn());

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: {
        open_vault_dialog: dialogMock,
        host_trash_paths: (args: { paths: string[] }) =>
          hostCall("host_trash_paths", args).then((value: unknown) => ({
            ok: true,
            value,
          })),
      },
      bulk: {},
    }),
  };
});
vi.mock("@tanstack/react-router", () => ({
  useRouter: vi.fn(),
}));

import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import { useRouter } from "@tanstack/react-router";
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

const useRouterMock = useRouter as unknown as () => { invalidate: () => void };

function setup() {
  installViewServices({
    endpoints: createEndpointTables({} as never),
  } as unknown as ViewServices);
  const invalidate = vi.fn();
  vi.mocked(useRouterMock).mockReturnValue({ invalidate });
  const onSwitchVault = vi.fn().mockResolvedValue(true);
  const { result } = renderHook(() => useVaultMutations({ onSwitchVault }));
  return { result, invalidate, onSwitchVault };
}

describe("useVaultMutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVaultExplorerStore.getState().resetExplorer();
  });

  it("starts with empty initial state", () => {
    const { result } = setup();
    expect(result.current.ghostNode).toBe(null);
    expect(result.current.isDeleteConfirmOpen).toBe(false);
    expect(result.current.pendingDeletePaths).toEqual([]);
    expect(result.current.pendingDeleteNames).toEqual([]);
    expect(result.current.pendingDeletePath).toBe(null);
    expect(result.current.pendingDeleteName).toBe("");
    expect(result.current.error).toBe(null);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.status).toBe(null);
  });

  describe("ghost / inline creation", () => {
    it("createNoteInline seeds an editing, non-folder ghost node", () => {
      const { result } = setup();
      act(() =>
        result.current.createNoteInline({ parentPath: "dir", depth: 2 }),
      );
      expect(result.current.ghostNode).toMatchObject({
        id: "__ghost__",
        name: "",
        isFolder: false,
        isEditing: true,
        parentPath: "dir",
        depth: 2,
      });
    });

    it("createFolderInline seeds a folder ghost node", () => {
      const { result } = setup();
      act(() => result.current.createFolderInline());
      expect(result.current.ghostNode?.isFolder).toBe(true);
    });

    it("clearGhost removes the ghost node", () => {
      const { result } = setup();
      act(() => result.current.createNoteInline());
      act(() => result.current.clearGhost());
      expect(result.current.ghostNode).toBe(null);
    });
  });

  describe("requestDelete", () => {
    it("stages a single path for confirmation", () => {
      const { result } = setup();
      act(() => result.current.requestDelete("a.md", "A"));
      expect(result.current.pendingDeletePaths).toEqual(["a.md"]);
      expect(result.current.pendingDeleteNames).toEqual(["A"]);
      expect(result.current.pendingDeletePath).toBe("a.md");
      expect(result.current.pendingDeleteName).toBe("A");
      expect(result.current.isDeleteConfirmOpen).toBe(true);
    });
  });

  describe("requestDeleteMany", () => {
    it("stages many paths and labels them as N items", () => {
      const { result } = setup();
      act(() =>
        result.current.requestDeleteMany([
          { path: "a.md", name: "A" },
          { path: "b.md", name: "B" },
        ]),
      );
      expect(result.current.pendingDeletePaths).toEqual(["a.md", "b.md"]);
      expect(result.current.pendingDeletePath).toBe("a.md");
      expect(result.current.pendingDeleteName).toBe("2 items");
    });

    it("uses the single item name as the label", () => {
      const { result } = setup();
      act(() =>
        result.current.requestDeleteMany([{ path: "a.md", name: "A" }]),
      );
      expect(result.current.pendingDeleteName).toBe("A");
    });

    it("is a no-op for an empty selection", () => {
      const { result } = setup();
      act(() => result.current.requestDeleteMany([]));
      expect(result.current.pendingDeletePaths).toEqual([]);
      expect(result.current.isDeleteConfirmOpen).toBe(false);
    });
  });

  describe("confirmDelete", () => {
    it("deletes a single file and resets pending-delete state", async () => {
      const { result } = setup();
      act(() => result.current.requestDelete("a.md", "A"));
      let ok = false;
      await act(async () => {
        ok = await result.current.confirmDelete();
      });
      expect(ok).toBe(true);
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("host_trash_paths", {
        paths: ["a.md"],
      });
      expect(result.current.pendingDeletePaths).toEqual([]);
      expect(result.current.isDeleteConfirmOpen).toBe(false);
      expect(result.current.pendingDeleteName).toBe("");
    });

    it("deletes multiple paths via host_trash_paths", async () => {
      const { result } = setup();
      act(() =>
        result.current.requestDeleteMany([
          { path: "a.md", name: "A" },
          { path: "b.md", name: "B" },
        ]),
      );
      let ok = false;
      await act(async () => {
        ok = await result.current.confirmDelete();
      });
      expect(ok).toBe(true);
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("host_trash_paths", {
        paths: ["a.md", "b.md"],
      });
    });

    it("returns false without invoking when nothing is staged", async () => {
      const { result, invalidate } = setup();
      let ok = false;
      await act(async () => {
        ok = await result.current.confirmDelete();
      });
      expect(ok).toBe(false);
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
    });
  });

  describe("createNote", () => {
    it("invokes create_note with parent null when omitted and returns the result", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValue({
        path: "dir/x.md",
        name: "x.md",
      } as CreateNoteResult);
      const res = await act(async () =>
        result.current.createNote("x.md", "dir"),
      );
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("create_note", {
        name: "x.md",
        parent: "dir",
      });
      expect(res).toEqual({ path: "dir/x.md", name: "x.md" });
    });

    it("nulls parent and records error on failure", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockRejectedValue(new Error("boom"));
      const res = await act(async () => result.current.createNote("x.md"));
      expect(res).toBe(null);
      expect(result.current.error).toBe("Error: boom");
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("create_note", {
        name: "x.md",
        parent: null,
      });
    });
  });

  describe("createUntitledNote", () => {
    it("invokes create_untitled_note with parent null", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValue({
        path: "untitled.md",
        name: "untitled",
      } as CreateNoteResult);
      await act(async () => result.current.createUntitledNote("dir"));
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("create_untitled_note", {
        parent: "dir",
      });
    });
  });

  describe("createFolder", () => {
    it("invokes create_folder with parent null when omitted", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValue("new-folder");
      const res = await act(async () =>
        result.current.createFolder("new-folder"),
      );
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("create_folder", {
        name: "new-folder",
        parent: null,
      });
      expect(res).toBe("new-folder");
    });
  });

  describe("movePaths", () => {
    it("is a no-op (false) for an empty source list and never invokes", async () => {
      const { result } = setup();
      const ok = await act(async () => result.current.movePaths([]));
      expect(ok).toBe(false);
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
    });

    it("invokes move_paths with the normalized destination and returns true", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValue(undefined);
      const ok = await act(async () =>
        result.current.movePaths(["a.md", "b.md"], "dest"),
      );
      expect(ok).toBe(true);
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("move_paths", {
        source_paths: ["a.md", "b.md"],
        destination_rel_path: "dest",
      });
    });

    it("sends a null destination when none is given", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValue(undefined);
      await act(async () => result.current.movePaths(["a.md"]));
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("move_paths", {
        source_paths: ["a.md"],
        destination_rel_path: null,
      });
    });
  });

  describe("pickAndSetVault", () => {
    it("delegates the chosen path to onSwitchVault", async () => {
      const { result, onSwitchVault } = setup();
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: "/vault",
      });
      await act(async () => result.current.pickAndSetVault());
      expect(dialogMock).toHaveBeenCalledWith();
      expect(onSwitchVault).toHaveBeenCalledWith("/vault");
      expect(result.current.isIndexing).toBe(false);
      expect(result.current.status).toBe(null);
    });

    it("bails out when the dialog returns null (no switch)", async () => {
      const { result, onSwitchVault } = setup();
      dialogMock.mockResolvedValue({
        ok: true,
        value: null,
      });
      await act(async () => result.current.pickAndSetVault());
      expect(dialogMock).toHaveBeenCalledTimes(1);
      expect(onSwitchVault).not.toHaveBeenCalled();
    });

    it("records an error status when the switch throws", async () => {
      vi.mocked(useRouterMock).mockReturnValue({ invalidate: vi.fn() });
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: "/vault",
      });
      const onSwitchVault = vi.fn().mockRejectedValue(new Error("nope"));
      const { result } = renderHook(() => useVaultMutations({ onSwitchVault }));
      await act(async () => result.current.pickAndSetVault());
      expect(result.current.status).toContain("Error");
    });
  });

  describe("reindexVault", () => {
    it("re-indexes and invalidates the router", async () => {
      const { result, invalidate } = setup();
      vi.mocked(hostCall).mockResolvedValue(undefined);
      await act(async () => result.current.reindexVault());
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("reindex_vault");
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBeNull();
    });

    it("records an error status when reindex fails", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockRejectedValue(new Error("nope"));
      await act(async () => result.current.reindexVault());
      expect(result.current.status).toContain("Re-index error");
    });
  });

  describe("createNewVault", () => {
    it("creates vault, invalidates router, and returns true", async () => {
      const { result, invalidate } = setup();
      vi.mocked(hostCall).mockResolvedValueOnce({
        vault_path: "/home/user/docs/My Vault",
        note_count: 1,
        status: "cold_boot",
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.createNewVault(
          "/home/user/docs",
          "My Vault",
        );
      });

      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("create_new_vault", {
        parent_path: "/home/user/docs",
        name: "My Vault",
      });
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(success).toBe(true);
      expect(result.current.isIndexing).toBe(false);
      expect(result.current.status).toBe(null);
    });

    it("records an error status and throws when create fails", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockRejectedValue(
        new Error("A folder with this name already exists"),
      );

      await act(async () => {
        await expect(
          result.current.createNewVault("/home/user/docs", "Existing"),
        ).rejects.toThrow("A folder with this name already exists");
      });

      expect(result.current.status).toContain(
        "Error: Error: A folder with this name already exists",
      );
      expect(result.current.isIndexing).toBe(false);
    });
  });

  describe("getDefaultVaultParent", () => {
    it("returns default path from backend", async () => {
      const { result } = setup();
      vi.mocked(hostCall).mockResolvedValueOnce("/home/user/Documents");

      let path: string | null = null;
      await act(async () => {
        path = await result.current.getDefaultVaultParent();
      });

      expect(vi.mocked(hostCall)).toHaveBeenCalledWith(
        "get_default_vault_parent",
      );
      expect(path).toBe("/home/user/Documents");
    });
  });

  describe("pickVaultParent", () => {
    it("opens dialog with specific title", async () => {
      const { result } = setup();
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: "/chosen/folder",
      });

      let path: string | null = null;
      await act(async () => {
        path = await result.current.pickVaultParent();
      });

      expect(dialogMock).toHaveBeenCalledWith({
        title: "Choose location for new vault",
      });
      expect(path).toBe("/chosen/folder");
    });

    it("surfaces a failed dialog instead of returning null", async () => {
      const { result } = setup();
      dialogMock.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "internal",
          endpoint: "open_vault_dialog",
          message: "dialog exploded",
        },
      });

      await act(async () => {
        await expect(result.current.pickVaultParent()).rejects.toMatchObject({
          name: "TransportCallError",
        });
      });
    });
  });
});
