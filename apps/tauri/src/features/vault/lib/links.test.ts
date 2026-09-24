import { describe, expect, it } from "vitest";
import type { FlatTreeNode } from "../types";
import { findLinkTarget } from "./links";

const folder: FlatTreeNode = {
  path: "/vault/Projects/Active",
  name: "Active",
  relPath: "Projects/Active",
  kind: "folder",
  depth: 0,
  childCount: 1,
};

const note: FlatTreeNode = {
  path: "/vault/Active.md",
  name: "Active.md",
  relPath: "Active.md",
  kind: "file",
  depth: 0,
  childCount: 0,
};

describe("findLinkTarget", () => {
  it("prefers folders over notes", () => {
    expect(findLinkTarget([note, folder], "Active")?.type).toBe("folder");
  });

  it("matches path-qualified links case-insensitively", () => {
    expect(findLinkTarget([folder], "projects/active")?.relPath).toBe(
      "Projects/Active",
    );
  });

  it("matches absolute folder paths", () => {
    expect(findLinkTarget([folder], folder.path)?.type).toBe("folder");
  });

  it("returns absolute note paths", () => {
    expect(findLinkTarget([note], "Active")?.path).toBe("/vault/Active.md");
  });
});
