import { describe, expect, it } from "vitest";
import type { BaseRow } from "../types";
import {
  buildVaultFolderRows,
  filterMovablePaths,
  folderMoveOptions,
  resolveMoveTargets,
} from "./folderMove";

function row(path: string, isFolder = false): BaseRow {
  return {
    path,
    is_folder: isFolder,
    cells: {},
    group: null,
  };
}

describe("folderMove", () => {
  it("filters out no-op moves and duplicates", () => {
    expect(
      filterMovablePaths(["parent/a.md", "parent/a.md", "other/b.md"], "parent"),
    ).toEqual(["other/b.md"]);
    expect(filterMovablePaths(["root.md", "sub/nested.md"], "")).toEqual([
      "sub/nested.md",
    ]);
  });

  it("excludes self, descendants, and already-parented folders in candidate order", () => {
    const vaultRoot = row("", true);
    const folderA = row("root/a", true);
    const folderAChild = row("root/a/sub", true);
    const folderB = row("root/b", true);
    const note = row("root/a/note.md", false);
    const rootNote = row("top.md", false);

    expect(
      resolveMoveTargets([folderA], [vaultRoot, folderA, folderAChild, folderB]),
    ).toEqual([vaultRoot, folderB]);

    expect(
      resolveMoveTargets([note], [vaultRoot, folderA, folderAChild, folderB]),
    ).toEqual([vaultRoot, folderAChild, folderB]);

    expect(
      resolveMoveTargets([rootNote], [vaultRoot, folderA]),
    ).toEqual([folderA]);

    expect(
      resolveMoveTargets([note, folderB], [folderA, folderAChild, folderB]),
    ).toEqual([folderA, folderAChild]);
  });

  it("builds sorted vault folder rows with Vault root or falls back to local rows", () => {
    const local = [row("local", true)];
    expect(buildVaultFolderRows(undefined, local)).toEqual(local);
    expect(
      buildVaultFolderRows(["z/sub", "a", "z/sub", ""], local).map((r) => r.path),
    ).toEqual(["", "a", "z/sub"]);
  });

  it("maps folder rows to SearchablePicker options", () => {
    expect(
      folderMoveOptions([row("", true), row("vault/sub/Archive", true)]),
    ).toEqual([
      {
        id: "",
        label: "Vault root",
        icon: "folder",
        keywords: "vault root /",
      },
      {
        id: "vault/sub/Archive",
        label: "vault/sub/Archive",
        icon: "folder",
        keywords: "Archive",
      },
    ]);
  });
});
