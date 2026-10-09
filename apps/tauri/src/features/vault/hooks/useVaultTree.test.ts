import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { useVaultTree } from "./useVaultTree";
import type { FlatTreeNode } from "../types";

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
      path: "/vault/note.md",
      relPath: "note.md",
      kind: "file" as FlatTreeNode["kind"],
      depth: 0,
      childCount: 0,
      leafKind: "markdown",
    },
  ];
}

describe("useVaultTree hydrate triggers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invokeMock.mockReset().mockResolvedValue(new ArrayBuffer(0));
    vi.mocked(listen).mockReset().mockResolvedValue(unlisten);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hydrates on mount when boot reported the bytes already published", () => {
    renderHook(() => useVaultTree([], true));

    // No timer advance: the warm-vault cache-ready event fires before the
    // listener exists, so without this path the sidebar waits 2 s.
    expect(invokeMock).toHaveBeenCalledWith("get_vault_tree");
  });

  it("waits for the fallback timer when the bytes were not published at boot", () => {
    renderHook(() => useVaultTree([], false));

    expect(invokeMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(invokeMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("get_vault_tree");
  });

  it("does not fetch when the seed already carried the tree (vault switch)", () => {
    renderHook(() => useVaultTree(seedTree(), true));

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
