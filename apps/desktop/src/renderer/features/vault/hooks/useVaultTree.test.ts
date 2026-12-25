import { act, renderHook } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";


import { useVaultTree } from "./useVaultTree";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import { useVaultTreeStore } from "../store";
import type { FlatTreeNode } from "../types";
import { NESTED_TEST_TREE } from "../lib/visibleNodes.test";

const { treeMock, generationMock } = vi.hoisted(() => ({
  treeMock: vi.fn(),
  generationMock: vi.fn(() => 1),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: () => ({
      bulk: { get_vault_tree: treeMock },
      queries: {},
      hostCommands: {},
    }),
    createBrowserTransport: () => ({
      snapshotGeneration: generationMock,
      advanceGeneration: () => 0,
      adoptGeneration: () => {},
      send: vi.fn(),
      sendBinary: vi.fn(),
      sendBytes: vi.fn(),
      attachPort: () => {},
      shutdown: () => {},
      pendingCount: 0,
      droppedFrames: 0,
    }),
  };
});
vi.mock("../lib/binaryTree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/binaryTree")>();
  return {
    ...actual,
    decodeBinaryTree: vi.fn(() => [] as FlatTreeNode[]),
    decodeTreeColumns: vi.fn(() => ({
      ok: true as const,
      value: actual.columnsFromFlatNodes([]),
    })),
  };
});

const bulkMock = treeMock;
describe("useVaultTree refreshTree", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
    } as unknown as ViewServices);
    useVaultTreeStore.getState().resetTree();
  });

  beforeEach(() => {
    bulkMock.mockReset().mockResolvedValue({
      ok: true,
      value: new Uint8Array(0),
    });
  });

  it("reads the vault tree through the typed bulk namespace", async () => {
    const { result } = renderHook(() => useVaultTree());
    expect(bulkMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(bulkMock).toHaveBeenCalledOnce();
    expect(bulkMock).toHaveBeenCalledWith({});
  });

  it("keeps the current tree when the typed bulk read fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    bulkMock.mockResolvedValue({
      ok: false,
      error: {
        code: "internal",
        endpoint: "get_vault_tree",
        message: "core exploded",
      },
    });
    const { result } = renderHook(() => useVaultTree());

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(result.current.treeNodes).toEqual(NESTED_TEST_TREE);
    expect(errorSpy).toHaveBeenCalledWith(
      "[vaultTree] get_vault_tree failed:",
      expect.objectContaining({
        code: "internal",
        endpoint: "get_vault_tree",
        message: "core exploded",
      }),
    );
    errorSpy.mockRestore();
  });
  it("retries a stale read exactly once without touching the held tree", async () => {
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    generationMock
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(2);
    bulkMock
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "stale_generation",
          endpoint: "get_vault_tree",
          message: "stale generation",
        },
      })
      .mockImplementationOnce(async () => {
        expect(useVaultTreeStore.getState().treeNodes).toEqual(NESTED_TEST_TREE);
        return { ok: true, value: new Uint8Array(0) };
      });
    const { result } = renderHook(() => useVaultTree());

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(bulkMock).toHaveBeenCalledTimes(2);
  });

  it("stops after one retry when the replacement read is also stale", async () => {
    bulkMock.mockResolvedValue({
      ok: false,
      error: {
        code: "stale_generation",
        endpoint: "get_vault_tree",
        message: "stale generation",
      },
    });
    const { result } = renderHook(() => useVaultTree());

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(bulkMock).toHaveBeenCalledTimes(2);
  });

  it("resets and rebuilds the tree after a core restart", async () => {
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    bulkMock
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "core_restarted",
          endpoint: "get_vault_tree",
          message: "core restarted",
        },
      })
      .mockImplementationOnce(async () => {
        expect(useVaultTreeStore.getState().treeNodes).toEqual([]);
        return { ok: true, value: new Uint8Array(0) };
      });
    const { result } = renderHook(() => useVaultTree());

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(bulkMock).toHaveBeenCalledTimes(2);
  });

  it("retains nodes when setTreeNodes is called after initial empty tree", () => {
    const { result } = renderHook(() => useVaultTree());
    act(() => {
      result.current.setTreeNodes(NESTED_TEST_TREE);
    });
    expect(result.current.treeNodes).toEqual(NESTED_TEST_TREE);
  });
});

describe("useVaultTree visibleNodes & depth-bounded traversal (ADR-071)", () => {

  beforeEach(() => {
    useVaultTreeStore.getState().resetTree();
  });

  it("shows only depth-0 nodes when all folders are closed", () => {
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    const { result } = renderHook(() => useVaultTree());
    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "root.md",
    ]);
  });

  it("expands folder children while keeping closed subfolders collapsed", () => {
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    const { result } = renderHook(() => useVaultTree());

    act(() => {
      result.current.toggleFolder("folder-a");
    });

    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "folder-a/folder-b",
      "folder-a/child-a.md",
      "root.md",
    ]);
  });

  it("preserves nested folder expansion state across parent close and reopen", () => {
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    const { result } = renderHook(() => useVaultTree());

    // Open folder-a and folder-b
    act(() => {
      result.current.toggleFolder("folder-a");
    });
    act(() => {
      result.current.toggleFolder("folder-a/folder-b");
    });

    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "folder-a/folder-b",
      "folder-a/folder-b/nested.md",
      "folder-a/child-a.md",
      "root.md",
    ]);

    // Collapse parent folder-a
    act(() => {
      result.current.toggleFolder("folder-a");
    });

    // All descendants are skipped in O(1)
    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "root.md",
    ]);
    // folder-a/folder-b is STILL remembered in openFolders
    expect(result.current.openFolders.has("folder-a/folder-b")).toBe(true);

    // Reopening folder-a immediately restores folder-b as expanded
    act(() => {
      result.current.toggleFolder("folder-a");
    });

    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "folder-a/folder-b",
      "folder-a/folder-b/nested.md",
      "folder-a/child-a.md",
      "root.md",
    ]);
  });

});
