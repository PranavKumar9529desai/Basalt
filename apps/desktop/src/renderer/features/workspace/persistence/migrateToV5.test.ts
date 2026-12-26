import { describe, expect, it } from "vitest";
import { migrateToV5 } from "./migrateToV5";
import { validateWorkspaceSnapshot } from "./validate";

const VAULT = "/home/me/vault";

function v3Fixture() {
  return {
    version: 1,
    tabs: {
      version: 3,
      activePaneId: "pane-1",
      tabs: [
        {
          id: "t1",
          path: `${VAULT}/notes/a.md`,
          title: "a",
          viewType: "markdown",
          isPinned: true,
          createdAt: 100,
          history: [{ path: `${VAULT}/notes/prev.md` }],
          viewState: { localRoot: `${VAULT}/notes` },
        },
        {
          id: "t2",
          path: "notes\\b.md",
          title: "b",
          viewType: "markdown",
        },
      ],
      root: {
        id: "pane-1",
        type: "leaf",
        size: 1,
        tabGroup: { id: "g1", tabIds: ["t1", "t2"], activeTabId: "t2" },
      },
      docks: {
        left: {
          collapsed: false,
          width: 280,
          tabs: { fl: { viewType: "file-explorer", pinned: false, state: {} } },
          groups: [{ id: "lg", tabIds: ["fl"], activeTabId: "fl" }],
        },
        right: { collapsed: true, width: 300, tabs: {}, groups: [] },
      },
    },
    treeExpandedFolders: [
      "notes",
      "archive\\old",
      `${VAULT}/notes`,
      "folder://Docs\\Sub",
    ],
    recentFiles: ["notes/a.md"],
  };
}

function v4Fixture() {
  return {
    version: 1,
    tabs: {
      version: 4,
      tabs: [],
      root: {
        version: 4,
        main: {
          id: "pane-main",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "leaf-1",
              type: "leaf",
              state: { type: "markdown", state: { path: "notes/a.md" } },
            },
          ],
        },
        left: {
          id: "sidedock-left",
          type: "split",
          direction: "vertical",
          collapsed: false,
          width: 280,
          children: [],
        },
        right: {
          id: "sidedock-right",
          type: "split",
          direction: "vertical",
          collapsed: true,
          width: 300,
          children: [],
        },
        active: "leaf-1",
        vaultTree: {
          expandedPaths: ["notes", "projects\\2026", "notes"],
          sortOrder: "mtime-desc",
        },
      },
    },
    recentFiles: ["notes/a.md"],
  };
}

describe("migrateToV5", () => {
  it("migrates v3 outer envelopes into clean v5 snapshots with deduplicated openFolders", () => {
    const result = migrateToV5(v3Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe("migrated-v3");
    expect(result.snapshot.version).toBe(5);
    expect(result.snapshot.active).toBe("t2");
    expect(result.snapshot.openFolders).toEqual([
      "notes",
      "archive/old",
      "folder://Docs/Sub",
    ]);
    expect("vaultTree" in result.snapshot).toBe(false);
    expect("treeExpandedFolders" in result.snapshot).toBe(false);
    expect(result.snapshot.recentFiles).toEqual(["notes/a.md"]);
    expect(validateWorkspaceSnapshot(result.snapshot).ok).toBe(true);
  });

  it("migrates v4 snapshots, dropping vaultTree.sortOrder and outer duplicates", () => {
    const result = migrateToV5(v4Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe("migrated-v4");
    expect(result.snapshot.version).toBe(5);
    expect(result.snapshot.openFolders).toEqual(["notes", "projects/2026"]);
    expect("vaultTree" in result.snapshot).toBe(false);
    expect("treeExpandedFolders" in result.snapshot).toBe(false);
    expect(result.snapshot.recentFiles).toEqual(["notes/a.md"]);
    expect(validateWorkspaceSnapshot(result.snapshot).ok).toBe(true);
  });

  it("prefers outer treeExpandedFolders over inner v4 vaultTree.expandedPaths when present", () => {
    const fixture = {
      ...v4Fixture(),
      treeExpandedFolders: ["docs\\api"],
    };
    const result = migrateToV5(fixture, { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.openFolders).toEqual(["docs/api"]);
  });

  it("migrates bare v4 snapshots without outer envelope", () => {
    const bare = v4Fixture().tabs.root;
    const result = migrateToV5(bare, { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe("migrated-v4");
    expect(result.snapshot.openFolders).toEqual(["notes", "projects/2026"]);
    expect(validateWorkspaceSnapshot(result.snapshot).ok).toBe(true);
  });

  it("rejects malformed or unknown payloads without throwing", () => {
    expect(migrateToV5({ version: 2 }).ok).toBe(false);
    expect(migrateToV5({ version: 5 }).ok).toBe(false);
    expect(migrateToV5(null).ok).toBe(false);
    expect(
      migrateToV5({
        version: 4,
        main: {},
        left: {},
        right: {},
        active: null,
        vaultTree: { expandedPaths: "bad" },
      }).ok,
    ).toBe(false);
    expect(() => migrateToV5("truncated")).not.toThrow();
  });
});
