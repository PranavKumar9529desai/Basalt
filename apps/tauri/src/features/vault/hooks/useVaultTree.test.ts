import { act, renderHook } from "@testing-library/react";
import { startTransition } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { invoke } from "@tauri-apps/api/core";

import { useVaultTree } from "./useVaultTree";
import { useVaultTreeStore } from "../store";
import type { FlatTreeNode } from "../types";
import { NESTED_TEST_TREE } from "../lib/visibleNodes.test";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../lib/binaryTree", () => ({
  decodeBinaryTree: vi.fn(() => [] as FlatTreeNode[]),
}));

const invokeMock = vi.mocked(invoke);
describe("useVaultTree refreshTree", () => {
  beforeEach(() => {
    useVaultTreeStore.getState().resetTree();
  });

  beforeEach(() => {
    invokeMock.mockReset().mockResolvedValue(new ArrayBuffer(0));
  });

  it("invokes get_vault_tree when refreshTree is called", async () => {
    const { result } = renderHook(() => useVaultTree());
    expect(invokeMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.refreshTree();
    });

    expect(invokeMock).toHaveBeenCalledWith("get_vault_tree");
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

describe("useVaultTree optimistic mutations (React 19 useOptimistic)", () => {
  beforeEach(() => {
    useVaultTreeStore.getState().resetTree();
  });

  async function runWithPendingTransition(
    trigger: () => void,
    assert: () => void,
  ) {
    let resolveAction!: () => void;
    const pendingAction = new Promise<void>((r) => {
      resolveAction = r;
    });
    act(() => {
      void startTransition(async () => {
        trigger();
        await pendingAction;
      });
    });
    assert();
    act(() => {
      resolveAction();
    });
  }

  it("optimistically adds a file node into visible nodes", async () => {
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
    const { result } = renderHook(() => useVaultTree());
    const newNode: FlatTreeNode = {
      name: "new-note.md",
      path: "new-note.md",
      kind: "file",
      depth: 0,
      childCount: 0,
      leafKind: "markdown",
    };

    await runWithPendingTransition(
      () => result.current.applyOptimisticAction({ type: "add", node: newNode }),
      () => {
        expect(result.current.treeNodes.some((n) => n.path === "new-note.md")).toBe(true);
        expect(result.current.visibleNodes.some((n) => n.path === "new-note.md")).toBe(true);
      },
    );
  });

  it("optimistically deletes a file node and its sub-paths", async () => {
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
    const { result } = renderHook(() => useVaultTree());

    await runWithPendingTransition(
      () => result.current.applyOptimisticAction({ type: "delete", path: "root.md" }),
      () => {
        expect(result.current.treeNodes.some((n) => n.path === "root.md")).toBe(false);
        expect(result.current.visibleNodes.some((n) => n.path === "root.md")).toBe(false);
      },
    );
  });

  it("optimistically renames a file and cascades to its path", async () => {
    useVaultTreeStore.setState({ treeNodes: NESTED_TEST_TREE });
    const { result } = renderHook(() => useVaultTree());

    await runWithPendingTransition(
      () =>
        result.current.applyOptimisticAction({
          type: "rename",
          oldPath: "root.md",
          newPath: "renamed-root.md",
          newName: "renamed-root.md",
        }),
      () => {
        expect(result.current.treeNodes.some((n) => n.path === "renamed-root.md")).toBe(true);
        expect(result.current.treeNodes.some((n) => n.path === "root.md")).toBe(false);
      },
    );
  });
});
