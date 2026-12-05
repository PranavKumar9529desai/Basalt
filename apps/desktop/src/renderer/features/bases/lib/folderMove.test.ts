import { describe, expect, it } from "vitest";
import type { BaseRow } from "../types";
import {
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
  });

  it("excludes self, descendants, and already-parented folders in candidate order", () => {
    const folderA = row("root/a", true);
    const folderAChild = row("root/a/sub", true);
    const folderB = row("root/b", true);
    const note = row("root/a/note.md", false);

    expect(
      resolveMoveTargets([folderA], [folderA, folderAChild, folderB]),
    ).toEqual([folderB]);

    expect(
      resolveMoveTargets([note], [folderA, folderAChild, folderB]),
    ).toEqual([folderAChild, folderB]);

    expect(
      resolveMoveTargets([note, folderB], [folderA, folderAChild, folderB]),
    ).toEqual([folderA, folderAChild]);
  });

  it("maps folder rows to FilterablePicker options", () => {
    expect(folderMoveOptions([row("vault/sub/Archive", true)])).toEqual([
      {
        id: "vault/sub/Archive",
        label: "Archive",
        icon: "folder",
        keywords: "vault/sub/Archive",
      },
    ]);
  });
});
