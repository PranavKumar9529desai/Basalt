import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { useVaultTree } from "./useVaultTree";
import type { BootStageEvent, FlatTreeNode } from "../types";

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

  it("ignores non-ready stage events", async () => {
    renderHook(() => useVaultTree([]));
    await flushListener();

    emitStage("booting");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("does not hydrate when the seed already carried the tree", async () => {
    renderHook(() => useVaultTree(seedTree()));
    await flushListener();

    emitStage("ready");
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
