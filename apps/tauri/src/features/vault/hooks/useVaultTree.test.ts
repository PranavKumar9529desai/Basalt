import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { useVaultTree } from "./useVaultTree";
import type { BootStageEvent, FlatTreeNode } from "../types";
import { NESTED_TEST_TREE } from "../lib/visibleNodes.test";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(vi.fn())),
}));
vi.mock("../lib/binaryTree", () => ({
  decodeBinaryTree: vi.fn(() => [] as FlatTreeNode[]),
}));

const invokeMock = vi.mocked(invoke);
const unlisten = vi.fn();

function seedTree(): FlatTreeNode[] {
  return [
    {
      name: "note.md",
      path: "note.md",
      kind: "file" as FlatTreeNode["kind"],
      depth: 0,
      childCount: 0,
      leafKind: "markdown",
    },
  ];
}

type StageListener = (event: { payload: BootStageEvent }) => void;

describe("useVaultTree hydrate triggers", () => {
  let stageListener: StageListener | null;

  beforeEach(() => {
    invokeMock.mockReset().mockResolvedValue(new ArrayBuffer(0));
    stageListener = null;
    vi.mocked(listen).mockReset().mockImplementation((event, handler) => {
      if (event === "vault::stage") {
        stageListener = handler as StageListener;
      }
      return Promise.resolve(unlisten);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Flush the effect's async listen() registration. */
  async function flushListener() {
    await act(async () => {
      await Promise.resolve();
    });
  }

  function emitStage(stage: BootStageEvent["stage"]) {
    act(() => {
      stageListener?.({ payload: { generation: 1, stage } });
    });
  }

  it("hydrates when the stage event says ready and the seed is empty", async () => {
    renderHook(() => useVaultTree([]));
    await flushListener();

    expect(invokeMock).not.toHaveBeenCalled();
    emitStage("ready");
    expect(invokeMock).toHaveBeenCalledWith("get_vault_tree");
  });

  it("does not hydrate when the seed already carried the tree", async () => {
    renderHook(() => useVaultTree(seedTree()));
    await flushListener();

    emitStage("ready");
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe("useVaultTree visibleNodes & depth-bounded traversal (ADR-071)", () => {

  it("shows only depth-0 nodes when all folders are closed", () => {
    const { result } = renderHook(() => useVaultTree(NESTED_TEST_TREE));
    expect(result.current.visibleNodes.map((n) => n.path)).toEqual([
      "folder-a",
      "root.md",
    ]);
  });

  it("expands folder children while keeping closed subfolders collapsed", () => {
    const { result } = renderHook(() => useVaultTree(NESTED_TEST_TREE));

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
    const { result } = renderHook(() => useVaultTree(NESTED_TEST_TREE));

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
