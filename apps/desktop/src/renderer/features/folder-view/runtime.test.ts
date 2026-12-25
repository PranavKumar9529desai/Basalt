import { describe, expect, it, vi } from "vitest";
import type { FolderPathRow, FolderViewResult } from "./types";
import type { FolderViewWindowPort } from "./lib/folderWindow";
import {
  activateFolderViewRuntime,
  folderViewRuntimeDescriptor,
} from "./runtime";

function row(path: string, isFolder = false): FolderPathRow {
  return { path, is_folder: isFolder };
}

function result(path: string): FolderViewResult {
  return {
    folder_path: path,
    display_name: path,
    state: {
      version: 1,
      layout: "cards",
      sort: { field: "name", direction: "asc" },
      folders_first: true,
      manual_order: [],
    },
    items: [],
    total_count: 0,
    offset: 0,
    has_more: false,
  };
}

describe("folder-view runtime activation", () => {
  it("exposes descriptor metadata and sparse paging with eviction", () => {
    expect(folderViewRuntimeDescriptor).toMatchObject({
      id: "folder-view",
      name: "folder-view",
    });
    expect(folderViewRuntimeDescriptor.activate).toBe(activateFolderViewRuntime);
    const runtime = activateFolderViewRuntime({ pageSize: 2 });
    expect(runtime.id).toBe("folder-view");
    expect(runtime.getSnapshot()).toEqual({
      cursor: null,
      totalCount: 0,
      loadedCount: 0,
      loadedPages: [],
    });

    runtime.setPage(0, [{ path: "a.md" }, { path: "b.md" }], 5);
    runtime.setPage(4, [{ path: "e.md" }], 5);
    expect(runtime.getSnapshot().loadedPages).toEqual([0, 4]);
    expect(runtime.indexForPath("b.md")).toBe(1);
    expect(runtime.indexForPath("e.md")).toBe(4);

    expect(runtime.evictOutsideViewport(0, 1, 0)).toBe(1);
    expect(runtime.getSnapshot().loadedPages).toEqual([0]);
    expect(runtime.getSnapshot().totalCount).toBe(5);
    expect(runtime.indexForPath("e.md")).toBe(-1);

    runtime.reset();
    expect(runtime.getSnapshot()).toMatchObject({
      loadedCount: 0,
      totalCount: 0,
      cursor: null,
      loadedPages: [],
    });
    runtime.dispose();
  });

  it("steps the virtual cursor and resolves paths across resident slots", () => {
    const runtime = activateFolderViewRuntime();
    expect(runtime.stepCursor(5, 3, "ArrowRight")).toBe(0);
    expect(runtime.getCursor()).toBe(0);
    runtime.setCursor(2);
    expect(runtime.stepCursor(5, 3, "ArrowDown")).toBe(2);
    expect(runtime.getCursor()).toBe(2);
    runtime.setCursor(1);
    expect(runtime.stepCursor(5, 3, "ArrowRight")).toBe(2);
    expect(runtime.stepCursor(5, 3, "End")).toBe(4);
    expect(
      runtime.controller.findVirtualIndex(
        4,
        (index) => (index === 2 ? { path: "c.md" } : undefined),
        "c.md",
      ),
    ).toBe(2);
    runtime.dispose();
  });

  it("computes grid layout, preview slots, labels, and row identity", () => {
    const runtime = activateFolderViewRuntime();
    const layout = runtime.computeGridLayout(800);
    expect(layout.columnCount).toBe(3);
    expect(layout.cardWidth).toBeGreaterThan(0);
    expect(layout.rowStride).toBe(layout.cardHeight + layout.gridGap);

    expect(runtime.buildPreviewSlots(["note.md", "sub/"], 3)).toEqual([
      { kind: "file", path: "note.md" },
      { kind: "folder", path: "sub/" },
      { kind: "folder", path: null },
    ]);
    expect(runtime.buildPreviewSlots(["only.md"], 1)).toEqual([
      { kind: "file", path: "only.md" },
      { kind: "blank" },
      { kind: "blank" },
    ]);
    expect(runtime.controller.folderTileLabel("Projects/alpha/")).toBe("alpha");
    expect(runtime.controller.folderTileLabel(null)).toBe("Subfolder");

    const rows = [row("a.md"), row("b.md", true)];
    const key = runtime.controller.rowKey(rows[1]!);
    expect(runtime.controller.pathForRowKey(rows, key)).toBe("b.md");
    runtime.dispose();
  });

  it("applies folder move target rules and filters no-op moves", () => {
    const runtime = activateFolderViewRuntime();
    expect(
      runtime.filterMovablePaths(["parent/a.md", "parent/a.md", "other/b.md"], "parent"),
    ).toEqual(["other/b.md"]);
    expect(runtime.controller.canMovePathIntoFolder("root/a", "root/a/sub", true)).toBe(
      false,
    );
    expect(runtime.controller.canMovePathIntoFolder("note.md", "root", false)).toBe(true);

    const folders = [row("", true), row("root/a", true), row("root/b", true)];
    const targets = runtime.resolveMoveTargets([row("root/a", true)], folders);
    expect(targets.map((folder) => folder.path)).toEqual(["", "root/b"]);
    expect(runtime.controller.buildVaultFolderRows(["root/b", "root/a"], []).map((r) => r.path)).toEqual(
      ["", "root/a", "root/b"],
    );
    runtime.dispose();
  });

  it("hit-tests virtual slots and resolves drag sessions", () => {
    const runtime = activateFolderViewRuntime();
    const layout = {
      columnCount: 2,
      itemWidth: 220,
      itemHeight: 264,
      gap: 16,
      paddingInline: 16,
      paddingTop: 16,
    };
    const origin = { left: 0, top: 0, scrollTop: 0 };
    const paths = ["folder", "note.md"];
    const hit = runtime.hitTestVirtualGrid(paths, layout, origin, 100, 100);
    expect(hit?.hit.path).toBe("folder");
    expect(hit?.hit.inFolderZone).toBe(true);
    expect(runtime.controller.computeEdgeScrollVelocity(10, 0, 400)).toBeLessThan(0);

    const items = new Map([
      ["folder", { path: "folder", is_folder: true }],
      ["note.md", { path: "note.md", is_folder: false }],
    ]);
    const cards = [
      { path: "folder", left: 16, top: 16, width: 220, height: 264 },
      { path: "note.md", left: 252, top: 16, width: 220, height: 264 },
    ];
    const rect = { left: 252, top: 16, width: 220, height: 264 } as DOMRect;
    const session = runtime.controller.createPendingDragSession(
      { path: "note.md", is_folder: false },
      300,
      100,
      rect,
      220,
      264,
      ["folder", "note.md"],
      cards,
    );
    const active = runtime.advancedDrop(
      session,
      { clientX: 100, clientY: 100 },
      items,
      true,
      true,
    );
    expect(active?.dropTargetPath).toBe("folder");
    expect(runtime.controller.resolveGridDropOutcome(session, ["folder", "note.md"], true)).toEqual({
      kind: "move",
      paths: ["note.md"],
      targetFolderPath: "folder",
    });
    runtime.dispose();
  });

  it("routes host persistence through the injected port and fences dispose", async () => {
    let resolveWindow: ((value: FolderViewResult) => void) | undefined;
    const port: FolderViewWindowPort = {
      runWindow: vi.fn(
        () =>
          new Promise<FolderViewResult>((resolve) => {
            resolveWindow = resolve;
          }),
      ),
      patchView: vi.fn(async (input) => result(input.path)),
      resetView: vi.fn(async (input) => result(input.path)),
    };
    const runtime = activateFolderViewRuntime({ port });
    const pending = runtime.runWindow({ path: "root", offset: 0 });
    expect(port.runWindow).toHaveBeenCalledWith({ path: "root", offset: 0 });

    resolveWindow?.(result("root"));
    await expect(pending).resolves.toMatchObject({ folder_path: "root" });
    await expect(runtime.patchView({ path: "other", layout: "list" })).resolves.toMatchObject({
      folder_path: "other",
    });
    await expect(runtime.resetView({ path: "reset" })).resolves.toMatchObject({
      folder_path: "reset",
    });

    runtime.dispose();
    await expect(runtime.runWindow({ path: "root", offset: 0 })).resolves.toBeUndefined();
    expect(port.runWindow).toHaveBeenCalledTimes(1);
  });
});
