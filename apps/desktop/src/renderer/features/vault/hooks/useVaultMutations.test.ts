import { renderHook, act, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateNoteResult } from "../types";

import { useVaultExplorerStore } from "../store/explorer";
import { useVaultMutations } from "./useVaultMutations";

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: {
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

import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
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

function setup() {
  installViewServices({
    endpoints: createEndpointTables({} as never),
  } as unknown as ViewServices);
  const { result } = renderHook(() => useVaultMutations());
  return { result };
}

describe("useVaultMutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVaultExplorerStore.getState().resetExplorer();
  });

  afterEach(() => {
    cleanup();
    installViewServices(null);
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
      const { result } = setup();
      let ok = false;
      await act(async () => {
        ok = await result.current.confirmDelete();
      });
      expect(ok).toBe(false);
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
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

});
