import { describe, expect, it } from "vitest";
import type { DockState, TabId, TabModel } from "../types";
import { createLeaf, createSplit } from "./layoutTree";
import { computeLayoutPreset } from "./presets";

function makeTab(id: string, path: string): TabModel {
  return {
    id: id as TabId,
    path,
    title: path,
    viewType: "markdown",
    isPinned: false,
    isPreview: false,
    isDirty: false,
    createdAt: 1000,
    lastAccessedAt: 1000,
  };
}

function makeDocks(): { left: DockState; right: DockState } {
  return {
    left: {
      collapsed: true,
      width: 200,
      groups: [
        {
          id: "g-left",
          tabIds: ["tab:files", "tab:search"],
          activeTabId: "tab:search",
        },
      ],
      tabs: {
        "tab:files": { id: "tab:files", viewType: "file-explorer", pinned: false },
        "tab:search": { id: "tab:search", viewType: "search", pinned: false },
      },
    },
    right: {
      collapsed: false,
      width: 250,
      groups: [
        {
          id: "g-right",
          tabIds: ["tab:backlinks", "tab:tags"],
          activeTabId: "tab:tags",
        },
      ],
      tabs: {
        "tab:backlinks": { id: "tab:backlinks", viewType: "backlinks", pinned: false },
        "tab:tags": { id: "tab:tags", viewType: "tags", pinned: false },
      },
    },
  };
}

describe("computeLayoutPreset", () => {
  it("default layout: single pane, expands left dock with file-explorer, collapses right dock", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
      "tab:2": makeTab("tab:2", "note2.md"),
    };
    const leaf1 = createLeaf(["tab:1"]);
    const leaf2 = createLeaf(["tab:2"]);
    const root = createSplit("horizontal", leaf1, leaf2);
    const docks = makeDocks();

    const res = computeLayoutPreset({
      presetId: "default",
      root,
      activePaneId: leaf1.id,
      tabs,
      docks,
    });

    expect(res.root.type).toBe("leaf");
    if (res.root.type === "leaf") {
      expect(res.root.tabGroup.tabIds).toContain("tab:1");
      expect(res.root.tabGroup.tabIds).toContain("tab:2");
      expect(res.root.tabGroup.activeTabId).toBe("tab:1");
    }

    expect(res.docks.left?.collapsed).toBe(false);
    expect(res.docks.left?.width).toBe(260);
    expect(res.docks.left?.groups[0].activeTabId).toBe("tab:files");

    expect(res.docks.right?.collapsed).toBe(true);
    expect(res.docks.right?.width).toBe(280);
    expect(res.docks.right?.groups[0].activeTabId).toBe("tab:backlinks");
  });

  it("writing layout: single pane, collapses both left and right docks", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
    };
    const leaf = createLeaf(["tab:1"]);
    const docks = makeDocks();
    docks.left.collapsed = false;
    docks.right.collapsed = false;

    const res = computeLayoutPreset({
      presetId: "writing",
      root: leaf,
      activePaneId: leaf.id,
      tabs,
      docks,
    });

    expect(res.root.type).toBe("leaf");
    expect(res.docks.left?.collapsed).toBe(true);
    expect(res.docks.right?.collapsed).toBe(true);
  });

  it("review layout: 2 side-by-side panes (50/50 split), collapses left dock, expands right dock (320px)", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
      "tab:2": makeTab("tab:2", "note2.md"),
    };
    const leaf = createLeaf(["tab:1", "tab:2"]);
    const docks = makeDocks();

    const res = computeLayoutPreset({
      presetId: "review",
      root: leaf,
      activePaneId: leaf.id,
      tabs,
      docks,
    });

    expect(res.root.type).toBe("split");
    if (res.root.type === "split") {
      expect(res.root.orientation).toBe("horizontal");
      expect(res.root.children).toHaveLength(2);
      expect(res.root.children[0].type).toBe("leaf");
      expect(res.root.children[1].type).toBe("leaf");
    }

    expect(res.docks.left?.collapsed).toBe(true);
    expect(res.docks.right?.collapsed).toBe(false);
    expect(res.docks.right?.width).toBe(320);
    expect(res.docks.right?.groups[0].activeTabId).toBe("tab:backlinks");
  });

  it("review layout with single tab clones tab into second pane", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
    };
    const leaf = createLeaf(["tab:1"]);
    const docks = makeDocks();

    const res = computeLayoutPreset({
      presetId: "review",
      root: leaf,
      activePaneId: leaf.id,
      tabs,
      docks,
    });

    expect(res.root.type).toBe("split");
    const sourceId = "tab:1";
    const cloned = Object.values(res.newTabs ?? {})[0];
    expect(cloned).toBeDefined();
    expect(cloned.path).toBe("note1.md");
    expect(cloned.id).not.toBe(sourceId);
    expect(Object.keys(res.newTabs ?? {})).toEqual([cloned.id]);
    if (res.root.type === "split") {
      const second = res.root.children[1];
      if (second.type === "leaf") {
        expect(second.tabGroup.tabIds).toContain(cloned.id);
      }
    }
  });

  it("split layout: 2 side-by-side panes, expands left dock, collapses right dock", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
      "tab:2": makeTab("tab:2", "note2.md"),
    };
    const leaf = createLeaf(["tab:1", "tab:2"]);
    const docks = makeDocks();

    const res = computeLayoutPreset({
      presetId: "split",
      root: leaf,
      activePaneId: leaf.id,
      tabs,
      docks,
    });

    expect(res.root.type).toBe("split");
    if (res.root.type === "split") {
      expect(res.root.orientation).toBe("horizontal");
      expect(res.root.children).toHaveLength(2);
    }

    expect(res.docks.left?.collapsed).toBe(false);
    expect(res.docks.left?.width).toBe(260);
    expect(res.docks.left?.groups[0].activeTabId).toBe("tab:files");
    expect(res.docks.right?.collapsed).toBe(true);
  });

  it("produces valid layout tree and tab references assignable to snapshot structure", () => {
    const tabs: Record<TabId, TabModel> = {
      "tab:1": makeTab("tab:1", "note1.md"),
    };
    const leaf = createLeaf(["tab:1"]);
    const docks = makeDocks();

    const res = computeLayoutPreset({
      presetId: "split",
      root: leaf,
      activePaneId: leaf.id,
      tabs,
      docks,
    });

    const allTabs = { ...tabs, ...res.newTabs };
    expect(res.root.type).toBe("split");
    if (res.root.type === "split") {
      const leftLeaf = res.root.children[0];
      const rightLeaf = res.root.children[1];
      if (leftLeaf.type === "leaf" && rightLeaf.type === "leaf") {
        expect(allTabs[leftLeaf.tabGroup.tabIds[0]]).toBeDefined();
        expect(allTabs[rightLeaf.tabGroup.tabIds[0]]).toBeDefined();
      }
    }
  });
});
