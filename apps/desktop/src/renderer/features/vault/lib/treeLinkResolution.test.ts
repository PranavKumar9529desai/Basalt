import { describe, expect, it } from "vitest";
import type { FlatTreeNode } from "../types";
import { VaultTreeIndex } from "./treeIndex";

const findLinkTarget = (nodes: FlatTreeNode[], name: string) =>
  VaultTreeIndex.from(nodes).findLinkTarget(name);

const folder: FlatTreeNode = {
  path: "Projects/Active",
  name: "Active",
  kind: "folder",
  depth: 0,
  childCount: 1,
  linkKeys: [
    { key: "projects/active", rank: 0 },
    { key: "projects/active/", rank: 0 },
    { key: "active", rank: 2 },
    { key: "active/", rank: 2 },
  ],
};

const note: FlatTreeNode = {
  path: "Active.md",
  name: "Active.md",
  kind: "file",
  depth: 0,
  childCount: 0,
  linkKeys: [
    { key: "active.md", rank: 0 },
    { key: "active", rank: 1 },
  ],
};

describe("findLinkTarget", () => {
  it("prefers notes over folders for standard links", () => {
    expect(findLinkTarget([note, folder], "Active")?.type).toBe("note");
    expect(findLinkTarget([note, folder], "Active")?.path).toBe("Active.md");
  });

  it("targets folder when trailing slash is present", () => {
    expect(findLinkTarget([note, folder], "Active/")?.type).toBe("folder");
    expect(findLinkTarget([note, folder], "Projects/Active/")?.path).toBe(
      "Projects/Active",
    );
  });

  it("falls back to folders when no matching note exists", () => {
    expect(findLinkTarget([folder], "Active")?.type).toBe("folder");
    expect(findLinkTarget([folder], "projects/active")?.path).toBe(
      "Projects/Active",
    );
  });

  it("matches folder path", () => {
    expect(findLinkTarget([folder], folder.path)?.type).toBe("folder");
  });

  it("returns note path", () => {
    expect(findLinkTarget([note], "Active")?.path).toBe("Active.md");
  });
});
