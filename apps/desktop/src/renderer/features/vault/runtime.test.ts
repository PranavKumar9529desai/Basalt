import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlatTreeNode } from "./types";
import { activateVaultRuntime, vaultRuntimeDescriptor } from "./runtime";

function treeNodes(): FlatTreeNode[] {
  return [
    { name: "docs", path: "docs", kind: "folder", depth: 0, childCount: 2, mtime: 1 },
    { name: "a.md", path: "docs/a.md", kind: "file", depth: 1, childCount: 0, mtime: 10 },
    { name: "b.md", path: "docs/b.md", kind: "file", depth: 1, childCount: 0, mtime: 20 },
    { name: "root.md", path: "root.md", kind: "file", depth: 0, childCount: 0, mtime: 30 },
  ];
}

describe("vault runtime activation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes consistent descriptor metadata and activates a real controller", () => {
    expect(vaultRuntimeDescriptor.id).toBe("vault");
    expect(vaultRuntimeDescriptor.name).toBe("vault");
    expect(vaultRuntimeDescriptor.activate).toBe(activateVaultRuntime);

    const runtime = activateVaultRuntime();
    expect(runtime.id).toBe("vault");
    expect(runtime.name).toBe("vault");
    expect(runtime.getSnapshot().treeNodes).toEqual([]);
    expect(runtime.controller.getSnapshot()).toBe(runtime.getSnapshot());
    runtime.dispose();
  });

  it("projects tree nodes, opens folders, and patches metadata in place", () => {
    const runtime = activateVaultRuntime();
    const nodes = treeNodes();
    const snapshots: string[][] = [];
    runtime.controller.subscribe((snapshot) => {
      snapshots.push(snapshot.visibleNodes.map((node) => node.path));
    });

    runtime.setTreeNodes(nodes);
    expect(runtime.getSnapshot().visibleNodes.map((node) => node.path)).toEqual([
      "docs",
      "root.md",
    ]);
    expect(runtime.getSnapshot().treeIndex.getByPath("docs/a.md")).toBeDefined();

    runtime.controller.openFolder("docs");
    expect(runtime.getSnapshot().visibleNodes.map((node) => node.path)).toEqual([
      "docs",
      "docs/a.md",
      "docs/b.md",
      "root.md",
    ]);
    expect(snapshots.length).toBe(2);

    const before = runtime.getSnapshot();
    runtime.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });
    const after = runtime.getSnapshot();
    expect(after.treeNodes).toBe(before.treeNodes);
    expect(after.visibleNodes).toBe(before.visibleNodes);
    expect(after.treeNodes[1]).toBe(nodes[1]);
    expect(after.treeNodes[1]?.mtime).toBe(99);
    runtime.dispose();
  });

  it("schedules refresh only when a heavy-sort metadata patch lands", () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn();
    const runtime = activateVaultRuntime({
      sortOrder: "mtime-desc",
      refreshDelayMs: 50,
      onRefresh,
    });
    runtime.setTreeNodes(treeNodes());

    runtime.applyVaultChanges({
      changes: [{ path: "docs/a.md", kind: "metadata", mtime: 99 }],
      truncated: false,
      needsTreeRefresh: false,
    });
    vi.advanceTimersByTime(60);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it("reset clears the tree while keeping open folders; dispose fences updates", () => {
    const runtime = activateVaultRuntime();
    runtime.setTreeNodes(treeNodes());
    runtime.controller.openFolder("docs");

    runtime.reset();
    expect(runtime.getSnapshot().treeNodes).toEqual([]);
    expect(runtime.getSnapshot().visibleNodes).toEqual([]);
    expect(runtime.getSnapshot().openFolders.has("docs")).toBe(true);

    runtime.setTreeNodes(treeNodes());
    runtime.dispose();
    runtime.dispose();
    runtime.setTreeNodes(treeNodes());
    expect(runtime.getSnapshot().treeNodes).toEqual([]);
  });
});
