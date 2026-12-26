import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEndpointTables } from "@workspace/platform";
import { createVaultTreePresentation, type VaultTreePresentation } from "../store";
import type { FlatTreeNode } from "../types";

const { treeMock } = vi.hoisted(() => ({ treeMock: vi.fn() }));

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
      snapshotGeneration: () => 1,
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

const encoder = new TextEncoder();

function encodeTree(
  nodes: {
    path: string;
    isFolder?: boolean;
    leafTag?: number;
    depth?: number;
    mtime?: number;
    keys?: { key: string; rank: number }[];
  }[],
): Uint8Array {
  const parts: number[] = [
    0x42, 0x54, 0x52, 0x45, 4, 0, 0, 0,
    nodes.length & 0xff,
    (nodes.length >> 8) & 0xff,
    (nodes.length >> 16) & 0xff,
    (nodes.length >> 24) & 0xff,
  ];
  for (const node of nodes) {
    const pathBytes = encoder.encode(node.path);
    parts.push((node.isFolder ? 1 : 0) | ((node.leafTag ?? 0) << 1));
    const depth = node.depth ?? 0;
    parts.push(depth & 0xff, (depth >> 8) & 0xff);
    parts.push(0, 0, 0, 0);
    const mtime = node.mtime ?? 0;
    parts.push(
      mtime & 0xff,
      (mtime >> 8) & 0xff,
      (mtime >> 16) & 0xff,
      (mtime >> 24) & 0xff,
    );
    parts.push(0, 0, 0, 0);
    parts.push(pathBytes.length & 0xff, (pathBytes.length >> 8) & 0xff);
    parts.push(...pathBytes);
    const keys = node.keys ?? [];
    parts.push(keys.length);
    for (const entry of keys) {
      const keyBytes = encoder.encode(entry.key);
      parts.push(entry.rank & 0xff);
      parts.push(keyBytes.length & 0xff, (keyBytes.length >> 8) & 0xff);
      parts.push(...keyBytes);
    }
  }
  return Uint8Array.from(parts);
}

const previousNodes: FlatTreeNode[] = [
  { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 1 },
  { name: "old.md", path: "docs/old.md", kind: "file", depth: 1, childCount: 0 },
];

describe("refreshVaultTree columnar decode", () => {
  let presentation: VaultTreePresentation;
  let useVaultTreeStore: VaultTreePresentation["store"];

  beforeEach(() => {
    presentation = createVaultTreePresentation();
    useVaultTreeStore = presentation.store;
    presentation.refresh.configureEndpoints(() => createEndpointTables({} as never));
    useVaultTreeStore.getState().resetTree();
    treeMock.mockReset();
  });

  afterEach(() => {
    presentation.dispose();
  });

  it("decodes BTRE bytes into the columnar index", async () => {
    treeMock.mockResolvedValue({
      ok: true,
      value: encodeTree([
        { path: "docs", isFolder: true, depth: 0 },
        {
          path: "docs/new.md",
          leafTag: 1,
          depth: 1,
          mtime: 12,
          keys: [{ key: "docs/new.md", rank: 0 }],
        },
      ]),
    });
    await presentation.refresh.refresh();
    const state = useVaultTreeStore.getState();
    expect(state.treeIndex.columns.paths).toEqual(["docs", "docs/new.md"]);
    expect(state.treeIndex.getByPath("docs/new.md")?.mtime).toBe(12);
    expect(state.treeVersion).toBeGreaterThan(0);
    expect(state.treeIndex.version).toBe(state.treeVersion);
    expect(state.visibleNodes.map((n) => n.path)).toEqual(["docs"]);
  });

  it("retains the previous index and logs the coded error on malformed bytes", async () => {
    useVaultTreeStore.getState().setTreeNodes(previousNodes);
    const before = useVaultTreeStore.getState();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    treeMock.mockResolvedValue({
      ok: true,
      value: new Uint8Array([0x42, 0x54, 0x52, 0x45, 4, 0, 0]),
    });
    await presentation.refresh.refresh();
    expect(useVaultTreeStore.getState().treeIndex).toBe(before.treeIndex);
    expect(useVaultTreeStore.getState().treeNodes).toBe(before.treeNodes);
    expect(errorSpy).toHaveBeenCalledWith(
      "[vaultTree] get_vault_tree decode failed:",
      expect.objectContaining({ code: "tree_truncated" }),
    );
    errorSpy.mockRestore();
  });
});
