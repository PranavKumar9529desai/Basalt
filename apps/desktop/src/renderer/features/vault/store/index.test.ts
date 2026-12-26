import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlatTreeNode } from "../types";
import { columnsFromFlatNodes } from "../lib/binaryTree";
import { VaultTreeIndex } from "../lib/treeIndex";
import {
  createVaultTreePresentation,
  type VaultTreeChangeBatch,
  type VaultTreePresentation,
} from "./index";

let presentation: VaultTreePresentation;
let refreshSpy: () => Promise<void>;
let useVaultTreeStore: VaultTreePresentation["store"];

function setActiveVaultSortOrder(order: "name-asc" | "mtime-desc") {
  presentation.setActiveSortOrder(order);
}

function setupPresentation(): void {
  presentation = createVaultTreePresentation();
  useVaultTreeStore = presentation.store;
  refreshSpy = vi.fn(async () => {});
  vi.spyOn(presentation.refresh, "refresh").mockImplementation(refreshSpy);
}

function seedTree(): FlatTreeNode[] {
  const nodes: FlatTreeNode[] = [
    { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 2, mtime: 1 },
    { name: "a.md", path: "docs/a.md", kind: "file", depth: 1, childCount: 0, mtime: 10 },
    { name: "b.md", path: "docs/b.md", kind: "file", depth: 1, childCount: 0, mtime: 20 },
    { name: "root.md", path: "root.md", kind: "file", depth: 0, childCount: 0, mtime: 30 },
  ];
  useVaultTreeStore.getState().setTreeNodes(nodes);
  return nodes;
}

function batch(
  changes: VaultTreeChangeBatch["changes"],
  overrides: Partial<VaultTreeChangeBatch> = {},
): VaultTreeChangeBatch {
  return { changes, truncated: false, needsTreeRefresh: false, ...overrides };
}

const metadata = (path: string, mtime: number) => ({ path, kind: "metadata" as const, mtime });

describe("useVaultTreeStore applyVaultChanges", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setupPresentation();
    setActiveVaultSortOrder("name-asc");
    useVaultTreeStore.getState().resetTree();
    useVaultTreeStore.getState().reset();
  });

  afterEach(() => {
    presentation.dispose();
    vi.useRealTimers();
  });

  it("patches mtime in place on metadata-only batches, keeping array identities", () => {
    const nodes = seedTree();
    useVaultTreeStore.getState().setOpenFolders(["docs"]);
    const before = useVaultTreeStore.getState();

    useVaultTreeStore.getState().applyVaultChanges(batch([metadata("docs/a.md", 99)]));

    const after = useVaultTreeStore.getState();
    expect(after.treeNodes).toBe(before.treeNodes);
    expect(after.visibleNodes).toBe(before.visibleNodes);
    expect(after.treeNodes[1]).toBe(nodes[1]);
    expect(after.treeNodes[1]?.mtime).toBe(99);
    expect(after.visibleNodes.find((n) => n.path === "docs/a.md")?.mtime).toBe(99);
    expect(after.visibleNodes.find((n) => n.path === "docs/b.md")).toBe(nodes[2]);
    expect(after.treeNodes[3]?.mtime).toBe(30);
  });

  it("patches a node hidden in a closed folder; opening the folder shows the new mtime", () => {
    seedTree();
    const before = useVaultTreeStore.getState();
    expect(before.visibleNodes.map((n) => n.path)).toEqual(["docs", "root.md"]);

    useVaultTreeStore
      .getState()
      .applyVaultChanges(batch([metadata("docs/a.md", 77)]));

    const patched = useVaultTreeStore.getState();
    expect(patched.visibleNodes).toBe(before.visibleNodes);
    expect(patched.treeNodes.find((n) => n.path === "docs/a.md")?.mtime).toBe(77);

    useVaultTreeStore.getState().setOpenFolders(["docs"]);
    expect(
      useVaultTreeStore
        .getState()
        .visibleNodes.find((n) => n.path === "docs/a.md")?.mtime,
    ).toBe(77);
  });

  it("schedules no refresh for unknown paths or unchanged mtimes under mtime sort", async () => {
    setActiveVaultSortOrder("mtime-desc");
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(
        batch([metadata("missing.md", 5), metadata("docs/a.md", 10)]),
      );

    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it("schedules a refresh after an effective patch under mtime sort", async () => {
    setActiveVaultSortOrder("mtime-desc");
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(batch([metadata("docs/a.md", 99)]));

    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it("schedules no refresh after an effective patch under name sort", async () => {
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(batch([metadata("docs/a.md", 99)]));

    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(useVaultTreeStore.getState().treeNodes[1]?.mtime).toBe(99);
  });

  it("skips the patch and schedules a refresh when the batch needs a tree refresh", async () => {
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(
        batch([metadata("docs/a.md", 99)], { needsTreeRefresh: true }),
      );

    expect(useVaultTreeStore.getState().treeNodes[1]?.mtime).toBe(10);
    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it("skips the patch and schedules a refresh when the batch is truncated", async () => {
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(batch([metadata("docs/a.md", 99)], { truncated: true }));

    expect(useVaultTreeStore.getState().treeNodes[1]?.mtime).toBe(10);
    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it("reset clears the projection and cancels a pending refresh", async () => {
    seedTree();

    useVaultTreeStore
      .getState()
      .applyVaultChanges(
        batch([metadata("docs/a.md", 99)], { needsTreeRefresh: true }),
      );
    useVaultTreeStore.getState().reset();

    const state = useVaultTreeStore.getState();
    expect(state.treeNodes).toEqual([]);
    expect(state.visibleNodes).toEqual([]);
    expect(state.treeIndex.getByPath("docs/a.md")).toBeUndefined();

    await vi.advanceTimersByTimeAsync(250);
    expect(refreshSpy).not.toHaveBeenCalled();
  });
});


describe("useVaultTreeStore columnar snapshots", () => {
  beforeEach(() => {
    setupPresentation();
    setActiveVaultSortOrder("name-asc");
    useVaultTreeStore.getState().resetTree();
  });

  afterEach(() => {
    presentation.dispose();
  });

  it("publishes metadata patches as a new version and notifies subscribers", () => {
    const columns = columnsFromFlatNodes([
      { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 2, mtime: 1 },
      { name: "a.md", path: "docs/a.md", kind: "file", depth: 1, childCount: 0, mtime: 10 },
      { name: "b.md", path: "docs/b.md", kind: "file", depth: 1, childCount: 0, mtime: 20 },
    ]);
    useVaultTreeStore.getState().setTreeColumns(columns);
    useVaultTreeStore.getState().setOpenFolders(["docs"]);
    const before = useVaultTreeStore.getState();
    const seen: number[] = [];
    const off = useVaultTreeStore.subscribe(
      (state) => state.treeIndex,
      (index) => seen.push(index.version),
    );

    useVaultTreeStore.getState().applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });

    const after = useVaultTreeStore.getState();
    expect(seen).toEqual([before.treeVersion + 1]);
    expect(after.treeIndex).not.toBe(before.treeIndex);
    expect(after.treeVersion).toBe(before.treeVersion + 1);
    expect(after.treeIndex.columns.flags).toBe(
      before.treeIndex.columns.flags,
    );
    expect(after.treeIndex.columns.mtime).not.toBe(
      before.treeIndex.columns.mtime,
    );
    expect(after.treeIndex.getByPath("docs/a.md")?.mtime).toBe(99);
    expect(before.treeIndex.getByPath("docs/a.md")?.mtime).toBe(10);
    expect(after.visibleNodes.find((n) => n.path === "docs/a.md")?.mtime).toBe(99);
    off();
  });

  it("retains the previous index on malformed BTRE bytes with a coded error", () => {
    useVaultTreeStore.getState().setTreeNodes(seedTree());
    const before = useVaultTreeStore.getState();
    const result = useVaultTreeStore
      .getState()
      .applyTreeBytes(new Uint8Array([1, 2, 3]));
    expect(result).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
    const after = useVaultTreeStore.getState();
    expect(after.treeIndex).toBe(before.treeIndex);
    expect(after.treeNodes).toBe(before.treeNodes);
    expect(after.visibleNodes).toBe(before.visibleNodes);
  });
});

describe("lazy tree store projection", () => {
  beforeEach(() => {
    setupPresentation();
    setActiveVaultSortOrder("name-asc");
  });

  afterEach(() => {
    presentation.dispose();
  });

  it("never materializes FlatTreeNode[] until treeNodes is read", () => {
    const toFlatSpy = vi.spyOn(VaultTreeIndex.prototype, "toFlatNodes");
    try {
      const columns = columnsFromFlatNodes([
        { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 2, mtime: 1 },
        { name: "a.md", path: "docs/a.md", kind: "file", depth: 1, childCount: 0, mtime: 10 },
        { name: "b.md", path: "docs/b.md", kind: "file", depth: 1, childCount: 0, mtime: 20 },
      ]);
      useVaultTreeStore.getState().setTreeColumns(columns);
      useVaultTreeStore.getState().setOpenFolders(["docs"]);
      useVaultTreeStore.getState().applyVaultChanges(
        batch([metadata("docs/a.md", 99)]),
      );
      expect(toFlatSpy).not.toHaveBeenCalled();

      const nodes = useVaultTreeStore.getState().treeNodes;
      expect(toFlatSpy).toHaveBeenCalledTimes(1);
      expect(nodes.find((node) => node.path === "docs/a.md")?.mtime).toBe(99);
    } finally {
      toFlatSpy.mockRestore();
    }
  });
});
