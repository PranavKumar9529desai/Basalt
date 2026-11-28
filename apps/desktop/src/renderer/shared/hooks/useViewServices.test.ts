import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

import { VaultTreeIndex, type FlatTreeNode } from "../../features/vault";
import type { WorkspaceShellState } from "../types/workspaceShellState";
import { useViewServices } from "./useViewServices";
const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

/** Test fixture keys, shaped exactly like the ones Rust pushes (BTRE v4). */
const key = (entry: string, rank: number) => ({ key: entry, rank });

/** The workspace resolver, backed by the real index over `nodes`. */
function linkResolver(nodes: FlatTreeNode[]) {
  const index = VaultTreeIndex.from(nodes);
  return (name: string) => index.findLinkTarget(name);
}

function createMockAppContext(
  overrides: Partial<WorkspaceShellState> = {},
): WorkspaceShellState {
  return {
    vaultPath: "/home/user/vault",
    treeNodes: [],
    openNote: vi.fn(),
    renameNote: vi.fn(),
    findLinkTarget: () => undefined,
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
      linkKeys: [
        key("_attachments/photo.png", 0),
        key("photo.png", 2),
        key("photo", 3),
      ],
    },
    {
      path: "notes/photo.png.md",
      name: "photo.png.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("notes/photo.png.md", 0),
        key("photo.png.md", 2),
        key("photo.png", 3),
      ],
    },
    {
      path: "_attachments/widget.html",
      name: "widget.html",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("_attachments/widget.html", 0),
        key("widget.html", 2),
        key("widget", 3),
      ],
    },
    {
      path: "_attachments/diagram.svg",
      name: "diagram.svg",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("_attachments/diagram.svg", 0),
        key("diagram.svg", 2),
        key("diagram", 3),
      ],
    },
    {
      path: "folder/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("folder/duplicate.png", 0), key("duplicate.png", 2)],
    },
    {
      path: "other/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("other/duplicate.png", 0), key("duplicate.png", 2)],
    },
  ];

  it("is undefined when vaultPath is empty", () => {
    const ws = createMockAppContext({ vaultPath: "" });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset).toBeUndefined();
  });

  it("resolves direct vault-relative paths to convertFileSrc asset URLs", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("_attachments/photo.png");
    expect(url).toBe(
      "asset://localhost//home/user/vault/_attachments/photo.png",
    );
  });

  it("encodes spaces in asset paths", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(
      result.current.resolveAsset?.("_attachments/IBM MainFrame/IMG.png"),
    ).toBe(
      "asset://localhost//home/user/vault/_attachments/IBM%20MainFrame/IMG.png",
    );
  });

  it("resolves filename with extension via tree nodes", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("photo.png");
    expect(url).toBe(
      "asset://localhost//home/user/vault/_attachments/photo.png",
    );
  });

  it("resolves filename stem without extension to matching asset", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("diagram");
    expect(url).toBe(
      "asset://localhost//home/user/vault/_attachments/diagram.svg",
    );
  });

  it("normalizes Windows-style backslashes in vaultPath and targets", () => {
    const ws = createMockAppContext({
      vaultPath: "C:\\Users\\alice\\vault\\",
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    const url = result.current.resolveAsset?.("_attachments\\photo.png");
    expect(url).toBe(
      "asset://localhost/C:/Users/alice/vault/_attachments/photo.png",
    );
  });

  it("returns null for non-media file extensions", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("notes/photo.png.md")).toBeNull();
    expect(result.current.resolveAsset?.("document.txt")).toBeNull();
  });

  it("never mints an asset URL for an html widget", () => {
    // `.html` is a sandboxed widget (`widget://`), never an `asset://`
    // document: that origin is privileged and unsandboxed, so an asset URL
    // would execute pasted code as a normal document (ADR-104).
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(
      result.current.resolveAsset?.("_attachments/widget.html"),
    ).toBeNull();
    expect(result.current.resolveAsset?.("widget")).toBeNull();
    expect(result.current.resolveAsset?.("unindexed/x.html")).toBeNull();
    // Other in-app kinds are untouched.
    expect(result.current.resolveAsset?.("_attachments/photo.png")).toBe(
      "asset://localhost//home/user/vault/_attachments/photo.png",
    );
  });

  it("resolves an ambiguous bare name deterministically", () => {
    // Two files answer `duplicate.png`. The index returns the best-ranked,
    // shallowest, path-ordered candidate instead of building a dead URL.
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("duplicate.png")).toBe(
      "asset://localhost//home/user/vault/folder/duplicate.png",
    );
  });
  it("falls back to direct vault path when target media file is unindexed", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("missing.png")).toBe(
      "asset://localhost//home/user/vault/missing.png",
    );
  });

  it("rejects path traversal attempts", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("../secret.png")).toBeNull();
    expect(result.current.resolveAsset?.("sub/../../secret.png")).toBeNull();
  });

  it("rejects absolute paths", () => {
    const ws = createMockAppContext({
      treeNodes,
      findLinkTarget: linkResolver(treeNodes),
    });
    const { result } = renderHook(() => useViewServices(ws));
    expect(result.current.resolveAsset?.("/etc/shadow.png")).toBeNull();
    expect(result.current.resolveAsset?.("C:/Windows/logo.png")).toBeNull();
  });
});
