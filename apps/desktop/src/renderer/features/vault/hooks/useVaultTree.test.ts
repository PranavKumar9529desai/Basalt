import { act, renderHook } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { bulk } from "@workspace/platform";

import { useVaultTree } from "./useVaultTree";
import { useVaultTreeStore } from "../store";
import type { FlatTreeNode } from "../types";
import { NESTED_TEST_TREE } from "../lib/visibleNodes.test";

vi.mock("@workspace/platform", () => ({
  bulk: {
    get_vault_tree: vi.fn(),
    get_graph: vi.fn(),
  },
}));
vi.mock("../lib/binaryTree", () => ({
  decodeBinaryTree: vi.fn(() => [] as FlatTreeNode[]),
}));

const bulkMock = vi.mocked(bulk.get_vault_tree);
describe("useVaultTree refreshTree", () => {
  beforeEach(() => {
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
    expect(bulkMock).toHaveBeenCalledWith();
  });

  it("keeps the current tree when the typed bulk read fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    useVaultTreeStore.getState().setTreeNodes(NESTED_TEST_TREE);
    bulkMock.mockResolvedValue({
      ok: false,
      error: {
        code: "request_failed",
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
        code: "request_failed",
        endpoint: "get_vault_tree",
        message: "core exploded",
      }),
    );
    errorSpy.mockRestore();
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
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
    const { result } = renderHook(() => useVaultTree());
    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "root.md",
    ]);
  });

  it("expands folder children while keeping closed subfolders collapsed", () => {
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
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
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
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
