import { describe, expect, it } from "vitest";
import { columnsFromFlatNodes } from "./binaryTree";
import {
  filterVisibleRows,
  filterVisibleTreeNodes,
  VisibleTreeCache,
} from "./visibleNodes";
import type { FlatTreeNode } from "../types";

export const NESTED_TEST_TREE: FlatTreeNode[] = [
    {
      name: "folder-a",
      path: "folder-a",
      kind: "folder",
      depth: 0,
      childCount: 2,
    },
    {
      name: "folder-b",
      path: "folder-a/folder-b",
      kind: "folder",
      depth: 1,
      childCount: 1,
    },
    {
      name: "nested.md",
      path: "folder-a/folder-b/nested.md",
      kind: "file",
      depth: 2,
      childCount: 0,
    },
    {
      name: "child-a.md",
      path: "folder-a/child-a.md",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      name: "root.md",
      path: "root.md",
      kind: "file",
      depth: 0,
      childCount: 0,
    },
  ];
describe("filterVisibleTreeNodes", () => {

  it("shows only depth-0 nodes when no folders are open", () => {
    const visible = filterVisibleTreeNodes(NESTED_TEST_TREE, new Set());
    expect(visible.map((n) => n.path)).toEqual(["folder-a", "root.md"]);
  });

  it("reveals immediate children when parent is open but keeps subfolders collapsed", () => {
    const visible = filterVisibleTreeNodes(NESTED_TEST_TREE, new Set(["folder-a"]));
    expect(visible.map((n) => n.path)).toEqual([
      "folder-a",
      "folder-a/folder-b",
      "folder-a/child-a.md",
      "root.md",
    ]);
  });

  it("reveals nested files when all ancestor folders are open", () => {
    const visible = filterVisibleTreeNodes(
      NESTED_TEST_TREE,
      new Set(["folder-a", "folder-a/folder-b"]),
    );
    expect(visible.map((n) => n.path)).toEqual([
      "folder-a",
      "folder-a/folder-b",
      "folder-a/folder-b/nested.md",
      "folder-a/child-a.md",
      "root.md",
    ]);
  });

  it("hides all descendants when parent is closed even if subfolder is marked open", () => {
    // folder-b is in the open set, but folder-a is closed
    const visible = filterVisibleTreeNodes(
      NESTED_TEST_TREE,
      new Set(["folder-a/folder-b"]),
    );
    expect(visible.map((n) => n.path)).toEqual(["folder-a", "root.md"]);
  });

  it("handles empty and single-item trees", () => {
    expect(filterVisibleTreeNodes([], new Set())).toEqual([]);
    expect(filterVisibleTreeNodes([NESTED_TEST_TREE[4]!], new Set())).toEqual([NESTED_TEST_TREE[4]!]);
  });
});


describe("filterVisibleRows columnar visibility", () => {
  it("matches filterVisibleTreeNodes for every open-folder subset", () => {
    const columns = columnsFromFlatNodes(NESTED_TEST_TREE);
    const folders = NESTED_TEST_TREE.filter((n) => n.kind === "folder").map(
      (n) => n.path,
    );
    const total = 1 << folders.length;
    for (let mask = 0; mask < total; mask++) {
      const open = new Set<string>();
      for (let i = 0; i < folders.length; i++) {
        if ((mask & (1 << i)) !== 0) open.add(folders[i]!);
      }
      const legacy = filterVisibleTreeNodes(NESTED_TEST_TREE, open);
      const rows = filterVisibleRows(columns, open);
      const columnar = Array.from(rows, (row) => columns.paths[row]!);
      expect(columnar).toEqual(legacy.map((node) => node.path));
    }
  });

  it("keeps nested collapsed ancestors hidden even when inner folders are open", () => {
    const columns = columnsFromFlatNodes(NESTED_TEST_TREE);
    const rows = filterVisibleRows(
      columns,
      new Set(["folder-a/folder-b"]),
    );
    expect(
      Array.from(rows, (row) => columns.paths[row]!),
    ).toEqual(["folder-a", "root.md"]);
  });

  it("walks a deep open chain iteratively and skips closed subtrees", () => {
    const deep: FlatTreeNode[] = [];
    const depth = 2_000;
    for (let i = 0; i < depth; i++) {
      deep.push({
        name: `f${i}`,
        path: i === 0 ? "f0" : `${deep[i - 1]!.path}/f${i}`,
        kind: "folder",
        depth: i,
        childCount: 1,
      });
    }
    deep.push({
      name: "leaf.md",
      path: `${deep[depth - 1]!.path}/leaf.md`,
      kind: "file",
      depth,
      childCount: 0,
    });
    const columns = columnsFromFlatNodes(deep);
    const open = new Set(deep.map((node) => node.path));
    const allRows = filterVisibleRows(columns, open);
    expect(allRows.length).toBe(depth + 1);
    const closed = filterVisibleRows(columns, new Set());
    expect(closed.length).toBe(1);
    expect(columns.paths[closed[0]!]).toBe("f0");
  });

  it("caches visible selections by tree version, open-folders version and sort order", () => {
    const cache = new VisibleTreeCache();
    const rows = new Uint32Array([0]);
    const nodes = NESTED_TEST_TREE.slice(0, 1);
    const first = {
      key: { treeVersion: 1, openFoldersVersion: 1, sortOrder: "name-asc" },
      rows,
      nodes,
    };
    cache.set(first);
    expect(cache.get(first.key)).toBe(first);
    expect(
      cache.get({ ...first.key, treeVersion: 2 }),
    ).toBeNull();
    expect(
      cache.get({ ...first.key, openFoldersVersion: 2 }),
    ).toBeNull();
    expect(
      cache.get({ ...first.key, sortOrder: "mtime-desc" }),
    ).toBeNull();
    cache.rekey({ ...first.key, treeVersion: 2 });
    expect(cache.get({ ...first.key, treeVersion: 2 })?.nodes).toBe(nodes);
    cache.clear();
    expect(cache.get(first.key)).toBeNull();
  });
});
