import type * as PlatformModule from "@workspace/platform";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof PlatformModule>();
  // Keep the real `convertFileSrc`: mocking it was how the URL form silently
  // diverged from production (`asset://%2F…`, rejected by Chromium).
  return { ...actual, invoke: vi.fn() };
});

import type { FlatTreeNode } from "../../features/vault";
import type { WorkspaceShellState } from "../types/workspaceShellState";
import { useViewServices } from "./useViewServices";

function createMockAppContext(overrides: Partial<WorkspaceShellState> = {}): WorkspaceShellState {
  return {
    vaultPath: "/home/user/vault",
    treeNodes: [],
    openNote: vi.fn(),
    activeNote: null,
    renameNote: vi.fn(),
    findLinkTarget: vi.fn(),
    revealFolder: vi.fn(),
    ...overrides,
  } as unknown as WorkspaceShellState;
}

describe("useViewServices - resolveAsset", () => {
  const treeNodes: FlatTreeNode[] = [
    {
      path: "_attachments/photo.png",
      name: "photo.png",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "notes/photo.png.md",
      name: "photo.png.md",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "_attachments/diagram.svg",
      name: "diagram.svg",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "folder/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      path: "other/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
  ];

  it("is undefined when vaultPath is empty", () => {
    const ws = createMockAppContext({ vaultPath: "" });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset).toBeUndefined();
  });

  it("resolves direct vault-relative paths to convertFileSrc asset URLs", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("_attachments/photo.png");
    expect(url).toBe("asset://localhost//home/user/vault/_attachments/photo.png");
  });

  it("encodes spaces in asset paths", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(
      result.current.resolveAsset?.("_attachments/IBM MainFrame/IMG.png"),
    ).toBe(
      "asset://localhost//home/user/vault/_attachments/IBM%20MainFrame/IMG.png",
    );
  });

  it("resolves filename with extension via tree nodes", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("photo.png");
    expect(url).toBe("asset://localhost//home/user/vault/_attachments/photo.png");
  });

  it("resolves filename stem without extension to matching asset", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("diagram");
    expect(url).toBe("asset://localhost//home/user/vault/_attachments/diagram.svg");
  });

  it("normalizes Windows-style backslashes in vaultPath and targets", () => {
    const ws = createMockAppContext({
      vaultPath: "C:\\Users\\alice\\vault\\",
      treeNodes,
    });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("_attachments\\photo.png");
    expect(url).toBe("asset://localhost/C:/Users/alice/vault/_attachments/photo.png");
  });

  it("returns null for non-media file extensions", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("notes/photo.png.md")).toBeNull();
    expect(result.current.resolveAsset?.("document.txt")).toBeNull();
  });

  it("falls back to target path when stem match is ambiguous", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("duplicate.png")).toBe(
      "asset://localhost//home/user/vault/duplicate.png",
    );
  });
  it("falls back to direct vault path when target media file is unindexed", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("missing.png")).toBe(
      "asset://localhost//home/user/vault/missing.png",
    );
  });

  it("rejects path traversal attempts", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("../secret.png")).toBeNull();
    expect(result.current.resolveAsset?.("sub/../../secret.png")).toBeNull();
  });

  it("rejects absolute paths", () => {
    const ws = createMockAppContext({ treeNodes });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("/etc/shadow.png")).toBeNull();
    expect(result.current.resolveAsset?.("C:/Windows/logo.png")).toBeNull();
  });
});
