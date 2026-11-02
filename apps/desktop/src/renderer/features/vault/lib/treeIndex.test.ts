import { describe, expect, it } from "vitest";
import { VaultTreeIndex } from "./treeIndex";
import type { FlatTreeNode } from "../types";

function createSampleNodes(): FlatTreeNode[] {
  return [
    {
      name: "Projects",
      path: "Projects",
      kind: "folder",
      depth: 0,
      childCount: 2,
    },
    {
      name: "Active.md",
      path: "Projects/Active.md",
      kind: "file",
      depth: 1,
      childCount: 0,
    },
    {
      name: "Archive",
      path: "Projects/Archive",
      kind: "folder",
      depth: 1,
      childCount: 1,
    },
    {
      name: "Active.md",
      path: "Projects/Archive/Active.md",
      kind: "file",
      depth: 2,
      childCount: 0,
    },
    {
      name: "README.md",
      path: "README.md",
      kind: "file",
      depth: 0,
      childCount: 0,
    },
  ];
}

describe("VaultTreeIndex", () => {
  it("indexes nodes by path and provides O(1) lookup", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    expect(index.getByPath("README.md")?.name).toBe("README.md");
    expect(index.getByPath("Projects/Active.md")?.path).toBe("Projects/Active.md");
    expect(index.getByPath("NonExistent.md")).toBeUndefined();
    expect(index.isKnownPath("Projects")).toBe(true);
    expect(index.isKnownPath("Unknown")).toBe(false);
  });

  it("resolves bare wikilinks without extension", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    const target = index.findLinkTarget("README");
    expect(target).toEqual({
      type: "note",
      path: "README.md",
      name: "README.md",
    });
  });

  it("resolves path wikilinks", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    const target = index.findLinkTarget("Projects/Archive/Active");
    expect(target).toEqual({
      type: "note",
      path: "Projects/Archive/Active.md",
      name: "Active.md",
    });
  });

  it("disambiguates duplicate note names by proximity to sourcePath", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    // When linking from "Projects/Overview.md", it should prefer "Projects/Active.md" over Archive
    const near = index.findLinkTarget("Active", "Projects/Overview.md");
    expect(near?.path).toBe("Projects/Active.md");

    // When linking from "Projects/Archive/Old.md", it should prefer Archive
    const archived = index.findLinkTarget("Active", "Projects/Archive/Old.md");
    expect(archived?.path).toBe("Projects/Archive/Active.md");
  });

  it("resolves folder targets", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    const folder = index.findLinkTarget("Projects/");
    expect(folder).toEqual({
      type: "folder",
      path: "Projects",
      name: "Projects",
    });
  });

  it("handles case-insensitivity in link queries", () => {
    const nodes = createSampleNodes();
    const index = VaultTreeIndex.from(nodes);

    const target = index.findLinkTarget("readme");
    expect(target?.path).toBe("README.md");
  });
});
