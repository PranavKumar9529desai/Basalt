import { describe, expect, it } from "vitest";
import type { FlatTreeNode } from "../types";
import { findLinkTarget } from "./links";

const folder: FlatTreeNode = {
  path: "Projects/Active",
  name: "Active",
  kind: "folder",
  depth: 0,
  childCount: 1,
};

const note: FlatTreeNode = {
  path: "Active.md",
  name: "Active.md",
  kind: "file",
  depth: 0,
  childCount: 0,
};

describe("findLinkTarget", () => {
  it("prefers folders over notes", () => {
    expect(findLinkTarget([note, folder], "Active")?.type).toBe("folder");
  });

  it("matches path-qualified links case-insensitively", () => {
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
