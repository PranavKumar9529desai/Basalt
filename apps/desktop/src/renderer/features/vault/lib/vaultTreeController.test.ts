import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { columnsFromFlatNodes } from "./binaryTree";
import { installRealLinkKeyRules } from "./linkRulesTestUtils";
import { VaultTreeIndex, type LinkKeyRules } from "./treeIndex";
import {
  createVaultTreeController as createVaultTreeControllerBase,
  type VaultTreeControllerOptions,
  type VaultTreeSnapshot,
} from "./vaultTreeController";
import type { FlatTreeNode } from "../types";

let rules: LinkKeyRules;
beforeAll(() => {
  rules = installRealLinkKeyRules();
});

const createVaultTreeController = (
  options: VaultTreeControllerOptions = {},
) =>
  createVaultTreeControllerBase({
    ...options,
    linkKeyRules: options.linkKeyRules ?? rules,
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

const TREE_BYTES = encodeTree([
  {
    path: "docs",
    isFolder: true,
    depth: 0,
    keys: [{ key: "docs", rank: 0 }, { key: "docs/", rank: 0 }],
  },
  {
    path: "docs/a.md",
    leafTag: 1,
    depth: 1,
    mtime: 10,
    keys: [{ key: "docs/a.md", rank: 0 }, { key: "a", rank: 3 }],
  },
  {
    path: "docs/sub",
    isFolder: true,
    depth: 1,
    keys: [{ key: "docs/sub", rank: 0 }],
  },
  {
    path: "docs/sub/b.md",
    leafTag: 1,
    depth: 2,
    mtime: 20,
    keys: [{ key: "docs/sub/b.md", rank: 0 }],
  },
  {
    path: "root.md",
    leafTag: 1,
    depth: 0,
    mtime: 30,
    keys: [{ key: "root.md", rank: 0 }, { key: "root", rank: 3 }],
  },
]);

describe("VaultTreeController columnar model", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("decodes BTRE bytes into a versioned index and ancestor-correct visibility", () => {
    const controller = createVaultTreeController();
    const decoded = controller.applyTreeBytes(TREE_BYTES);
    expect(decoded.ok).toBe(true);
    let snapshot = controller.getSnapshot();
    expect(snapshot.treeVersion).toBe(1);
    expect(snapshot.treeIndex.version).toBe(1);
    expect(snapshot.treeIndex.columns.paths).toEqual([
      "docs",
      "docs/a.md",
      "docs/sub",
      "docs/sub/b.md",
      "root.md",
    ]);
    expect(snapshot.visibleNodes.map((n) => n.path)).toEqual([
      "docs",
      "root.md",
    ]);
    expect(snapshot.openFolders.size).toBe(0);

    controller.openFolder("docs/sub");
    snapshot = controller.getSnapshot();
    expect(snapshot.openFoldersVersion).toBe(1);
    expect(snapshot.treeVersion).toBe(1);
    expect(snapshot.visibleNodes.map((n) => n.path)).toEqual([
      "docs",
      "docs/a.md",
      "docs/sub",
      "docs/sub/b.md",
      "root.md",
    ]);

    controller.toggleFolder("docs");
    snapshot = controller.getSnapshot();
    expect(snapshot.openFoldersVersion).toBe(2);
    // Closing the ancestor hides the still-open nested folder subtree.
    expect(snapshot.visibleNodes.map((n) => n.path)).toEqual([
      "docs",
      "root.md",
    ]);
    expect(snapshot.treeIndex.findLinkTarget("a", "docs/sub/b.md")?.path).toBe(
      "docs/a.md",
    );
    expect(snapshot.treeIndex.findLinkTarget("root")?.path).toBe("root.md");
  });

  it("publishes metadata patches as a new version sharing unchanged column arrays", () => {
    const controller = createVaultTreeController();
    controller.applyTreeBytes(TREE_BYTES);
    controller.setOpenFolders(["docs"]);
    const before = controller.getSnapshot();
    const snapshots: VaultTreeSnapshot[] = [];
    const off = controller.subscribe((snapshot) => snapshots.push(snapshot));

    controller.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });

    const after = controller.getSnapshot();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toBe(after);
    expect(after.treeIndex).not.toBe(before.treeIndex);
    expect(after.treeVersion).toBe(before.treeVersion + 1);
    expect(after.treeIndex.version).toBe(before.treeIndex.version + 1);
    expect(after.treeIndex.columns.mtime).not.toBe(
      before.treeIndex.columns.mtime,
    );
    expect(after.treeIndex.columns.flags).toBe(before.treeIndex.columns.flags);
    expect(after.treeIndex.columns.depth).toBe(before.treeIndex.columns.depth);
    expect(after.treeIndex.columns.childCount).toBe(
      before.treeIndex.columns.childCount,
    );
    expect(after.treeIndex.columns.ctime).toBe(before.treeIndex.columns.ctime);
    expect(after.treeIndex.columns.paths).toBe(before.treeIndex.columns.paths);
    expect(after.treeIndex.columns.linkLookupRows).toBe(
      before.treeIndex.columns.linkLookupRows,
    );
    expect(after.treeIndex.columns.linkLookupRanks).toBe(
      before.treeIndex.columns.linkLookupRanks,
    );
    expect(after.treeIndex.getByPath("docs/a.md")?.mtime).toBe(99);
    expect(after.visibleNodes.find((n) => n.path === "docs/a.md")?.mtime).toBe(
      99,
    );
    // The earlier snapshot stays immutable.
    expect(before.treeIndex.getByPath("docs/a.md")?.mtime).toBe(10);
    expect(before.treeIndex.columns.mtime[1]).toBe(10);
    expect(after.treeNodes).not.toBe(before.treeNodes);

    // Unchanged metadata does not publish.
    controller.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });
    expect(controller.getSnapshot()).toBe(after);
    expect(snapshots).toHaveLength(1);
    off();
  });

  it("keeps legacy FlatTreeNode[] array/node identity while versioning the index", () => {
    const controller = createVaultTreeController();
    const nodes: FlatTreeNode[] = [
      { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 1, mtime: 1 },
      { name: "a.md", path: "docs/a.md", kind: "file", depth: 1, childCount: 0, mtime: 10 },
    ];
    controller.setTreeNodes(nodes);
    controller.setOpenFolders(["docs"]);
    const before = controller.getSnapshot();

    controller.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 77 }],
      truncated: false,
      needsTreeRefresh: false,
    });

    const after = controller.getSnapshot();
    expect(after.treeNodes).toBe(before.treeNodes);
    expect(after.visibleNodes).toBe(before.visibleNodes);
    expect(after.treeNodes[1]).toBe(nodes[1]);
    expect(nodes[1]?.mtime).toBe(77);
    expect(after.treeIndex).not.toBe(before.treeIndex);
    expect(after.treeIndex.version).toBe(before.treeIndex.version + 1);
    expect(before.treeIndex.getByPath("docs/a.md")?.mtime).toBe(10);
    expect(after.treeIndex.getByPath("docs/a.md")?.mtime).toBe(77);
  });

  it("retains the previous index and coded error on malformed BTRE bytes", () => {
    const controller = createVaultTreeController();
    controller.applyTreeBytes(TREE_BYTES);
    const before = controller.getSnapshot();
    const decoded = controller.applyTreeBytes(new Uint8Array([1, 2, 3]));
    expect(decoded).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
    expect(controller.getSnapshot()).toBe(before);
    expect(controller.getSnapshot().treeIndex).toBe(before.treeIndex);
    expect(controller.getSnapshot().visibleNodes.map((n) => n.path)).toEqual([
      "docs",
      "root.md",
    ]);
  });

  it("schedules refresh under mtime/ctime sorts and reset preserves folders", async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn();
    const controller = createVaultTreeController({
      sortOrder: "mtime-desc",
      refreshDelayMs: 50,
      onRefresh,
    });
    controller.applyTreeBytes(TREE_BYTES);
    controller.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });
    vi.advanceTimersByTime(60);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    controller.setOpenFolders(["docs"]);
    controller.reset();
    const reset = controller.getSnapshot();
    expect(reset.treeNodes).toEqual([]);
    expect(reset.visibleNodes).toEqual([]);
    expect(reset.openFolders.has("docs")).toBe(true);
    expect(reset.treeIndex.count).toBe(0);
    expect(reset.treeVersion).toBeGreaterThan(2);
    controller.dispose();
    controller.setTreeColumns(
      columnsFromFlatNodes([
        { name: "x.md", path: "x.md", kind: "file", depth: 0, childCount: 0 },
      ]),
    );
    expect(controller.getSnapshot().treeNodes).toEqual([]);
  });

  it("offers setTreeIndex and keeps sort/open state outside the index", () => {
    const controller = createVaultTreeController({ sortOrder: "name-desc" });
    const index = columnsFromFlatNodes([
      { name: "z.md", path: "z.md", kind: "file", depth: 0, childCount: 0 },
      { name: "a.md", path: "a.md", kind: "file", depth: 0, childCount: 0 },
    ]);
    const columns = index;
    controller.setTreeColumns(columns);
    const snapshot = controller.getSnapshot();
    expect(snapshot.treeNodes.map((n) => n.path)).toEqual(["z.md", "a.md"]);
    expect("openFolders" in snapshot.treeIndex).toBe(false);
    expect("sortOrder" in snapshot.treeIndex).toBe(false);
    expect(snapshot.treeIndex.columns).toBe(columns);
  });

  it("never calls toFlatNodes eagerly during decode, visibility, or metadata apply", () => {
    const controller = createVaultTreeController();
    const toFlatSpy = vi.spyOn(VaultTreeIndex.prototype, "toFlatNodes");
    try {
      const decoded = controller.applyTreeBytes(TREE_BYTES);
      expect(decoded.ok).toBe(true);
      controller.setOpenFolders(["docs"]);
      controller.toggleFolder("docs");
      controller.openFolder("docs");
      controller.applyVaultChanges({
        changes: [{ path: "docs/a.md", kind: "metadata", mtime: 42 }],
        truncated: false,
        needsTreeRefresh: false,
      });
      const rebuilt = VaultTreeIndex.decode(TREE_BYTES, 99, rules);
      expect(rebuilt.ok).toBe(true);
      if (rebuilt.ok) controller.setTreeIndex(rebuilt.index);
      expect(toFlatSpy).not.toHaveBeenCalled();

      // Reading the legacy `treeNodes` getter materializes lazily on demand.
      expect(controller.getSnapshot().treeNodes).toHaveLength(5);
      expect(toFlatSpy).toHaveBeenCalledTimes(1);
    } finally {
      toFlatSpy.mockRestore();
    }
  });
});
