import { describe, expect, it } from "vitest";
import { sortFlatTree } from "./sortTree";
import type { FlatTreeNode } from "../types";

function createTree(): FlatTreeNode[] {
  return [
    {
      name: "zebra.md",
      path: "/vault/zebra.md",
      relPath: "zebra.md",
      kind: "file",
      depth: 0,
      childCount: 0,
      mtime: 100,
      ctime: 500,
    },
    {
      name: "alpha.md",
      path: "/vault/alpha.md",
      relPath: "alpha.md",
      kind: "file",
      depth: 0,
      childCount: 0,
      mtime: 300,
      ctime: 100,
    },
    {
      name: "beta",
      path: "/vault/beta",
      relPath: "beta",
      kind: "folder",
      depth: 0,
      childCount: 2,
      mtime: 200,
      ctime: 200,
    },
    {
      name: "sub_z.md",
      path: "/vault/beta/sub_z.md",
      relPath: "beta/sub_z.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      mtime: 400,
      ctime: 50,
    },
    {
      name: "sub_a.md",
      path: "/vault/beta/sub_a.md",
      relPath: "beta/sub_a.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      mtime: 50,
      ctime: 400,
    },
  ];
}

describe("sortFlatTree", () => {
  it("sorts name-asc: folders first, then files A to Z", () => {
    const sorted = sortFlatTree(createTree(), "name-asc");
    const names = sorted.map((n) => n.name);
    // Root level: folder "beta" first, then files "alpha.md", "zebra.md"
    // Inside beta: "sub_a.md", "sub_z.md"
    expect(names).toEqual(["beta", "sub_a.md", "sub_z.md", "alpha.md", "zebra.md"]);
  });

  it("sorts name-desc: folders first, then files Z to A", () => {
    const sorted = sortFlatTree(createTree(), "name-desc");
    const names = sorted.map((n) => n.name);
    // Root level: folder "beta" first, then files "zebra.md", "alpha.md"
    // Inside beta: "sub_z.md", "sub_a.md"
    expect(names).toEqual(["beta", "sub_z.md", "sub_a.md", "zebra.md", "alpha.md"]);
  });

  it("sorts mtime-desc: modified new to old", () => {
    const sorted = sortFlatTree(createTree(), "mtime-desc");
    const names = sorted.map((n) => n.name);
    // Root files: alpha.md (300) > zebra.md (100)
    // Beta children: sub_z.md (400) > sub_a.md (50)
    expect(names).toEqual(["beta", "sub_z.md", "sub_a.md", "alpha.md", "zebra.md"]);
  });

  it("sorts mtime-asc: modified old to new", () => {
    const sorted = sortFlatTree(createTree(), "mtime-asc");
    const names = sorted.map((n) => n.name);
    // Root files: zebra.md (100) < alpha.md (300)
    // Beta children: sub_a.md (50) < sub_z.md (400)
    expect(names).toEqual(["beta", "sub_a.md", "sub_z.md", "zebra.md", "alpha.md"]);
  });

  it("sorts ctime-desc: created new to old", () => {
    const sorted = sortFlatTree(createTree(), "ctime-desc");
    const names = sorted.map((n) => n.name);
    // Root files: zebra.md (500) > alpha.md (100)
    // Beta children: sub_a.md (400) > sub_z.md (50)
    expect(names).toEqual(["beta", "sub_a.md", "sub_z.md", "zebra.md", "alpha.md"]);
  });

  it("sorts ctime-asc: created old to new", () => {
    const sorted = sortFlatTree(createTree(), "ctime-asc");
    const names = sorted.map((n) => n.name);
    // Root files: alpha.md (100) < zebra.md (500)
    // Beta children: sub_z.md (50) < sub_a.md (400)
    expect(names).toEqual(["beta", "sub_z.md", "sub_a.md", "alpha.md", "zebra.md"]);
  });

  it("returns unchanged for empty or single item tree", () => {
    expect(sortFlatTree([])).toEqual([]);
    const single = [createTree()[0]!];
    expect(sortFlatTree(single)).toEqual(single);
  });
});
