import { beforeAll, describe, expect, it } from "vitest";
import type { FlatTreeNode } from "../types";
import { VaultTreeIndex, type LinkKeyRules } from "./treeIndex";
import { installRealLinkKeyRules } from "./linkRulesTestUtils";

let rules: LinkKeyRules;
beforeAll(() => {
  rules = installRealLinkKeyRules();
});

const findLinkTarget = (
  nodes: FlatTreeNode[],
  name: string,
  sourcePath?: string,
) => VaultTreeIndex.from(nodes, 0, rules).findLinkTarget(name, sourcePath);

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

  it("prefers the same-folder note for an ambiguous name", () => {
    const near: FlatTreeNode = {
      ...note,
      path: "Projects/Active.md",
      depth: 1,
      linkKeys: [
        { key: "projects/active.md", rank: 0 },
        { key: "projects/active", rank: 1 },
        { key: "active.md", rank: 2 },
        { key: "active", rank: 3 },
      ],
    };
    const far: FlatTreeNode = {
      ...near,
      path: "Archive/Active.md",
      linkKeys: [
        { key: "archive/active.md", rank: 0 },
        { key: "archive/active", rank: 1 },
        { key: "active.md", rank: 2 },
        { key: "active", rank: 3 },
      ],
    };
    expect(
      findLinkTarget([far, near], "Active", "Projects/Overview.md")?.path,
    ).toBe("Projects/Active.md");
    expect(
      findLinkTarget([far, near], "Active", "Archive/Old.md")?.path,
    ).toBe("Archive/Active.md");
  });

  it("resolves relative and leading-root forms from the source", () => {
    const projectNote: FlatTreeNode = {
      ...note,
      path: "Projects/Active.md",
      depth: 1,
      linkKeys: [
        { key: "projects/active.md", rank: 0 },
        { key: "projects/active", rank: 1 },
        { key: "active.md", rank: 2 },
        { key: "active", rank: 3 },
      ],
    };
    const archiveNote: FlatTreeNode = {
      ...projectNote,
      path: "Projects/Archive/Active.md",
      depth: 2,
      linkKeys: [
        { key: "projects/archive/active.md", rank: 0 },
        { key: "projects/archive/active", rank: 1 },
        { key: "active.md", rank: 2 },
        { key: "active", rank: 3 },
        { key: "archive/active.md", rank: 6 },
        { key: "archive/active", rank: 6 },
      ],
    };
    const nodes = [projectNote, archiveNote];
    expect(
      findLinkTarget(nodes, "../Active", "Projects/Archive/Old.md")?.path,
    ).toBe("Projects/Active.md");
    expect(findLinkTarget(nodes, "/Projects/Archive/Active")?.path).toBe(
      "Projects/Archive/Active.md",
    );
    expect(findLinkTarget(nodes, "/Active", "Projects/Archive/Old.md")).toBeUndefined();
  });
});
