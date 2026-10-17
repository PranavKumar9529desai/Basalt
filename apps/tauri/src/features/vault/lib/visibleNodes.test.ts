import { describe, expect, it } from "vitest";
import { filterVisibleTreeNodes } from "./visibleNodes";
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
