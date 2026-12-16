// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { Workspace } from "../core/Workspace";
import type { WorkspaceTabs } from "../core/WorkspaceTabs";
import { WorkspacePersistenceController } from "./PersistenceController";
import {
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  readWorkspaceSnapshotPayload,
  toWorkspaceDbPayload,
} from "./hydrate";
import type { WorkspaceSnapshotV4 } from "./schema";

const VAULT = "/home/me/vault";

function v4Snapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "main-split",
      type: "split",
      direction: "horizontal",
      dimension: 100,
      children: [
        {
          id: "pane-a",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "tab-a",
              type: "leaf",
              pinned: true,
              state: { type: "markdown", state: { path: "notes/a.md" } },
            },
          ],
        },
        {
          id: "pane-b",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "tab-b",
              type: "leaf",
              state: { type: "graph", state: {} },
            },
          ],
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 310,
      children: [
        {
          id: "left-pane",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "explorer",
              type: "leaf",
              state: { type: "file-explorer", state: {} },
            },
          ],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 260,
      children: [],
    },
    active: "tab-a",
    vaultTree: { expandedPaths: ["notes"] },
  };
}

function v3Payload() {
  return {
    version: 1,
    tabs: {
      version: 3,
      activePaneId: "pane-1",
      tabs: [
        {
          id: "t1",
          path: "notes\\a.md",
          title: "a",
          viewType: "markdown",
          isPinned: false,
          createdAt: 1,
        },
      ],
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: { id: "g1", tabIds: ["t1"], activeTabId: "t1" },
      },
    },
    treeExpandedFolders: ["notes\\deep"],
  };
}

describe("WorkspaceDb payload adaptation", () => {
  it("round-trips a v4 snapshot through the Rust snapshot envelope", () => {
    const snapshot = v4Snapshot();
    const payload = toWorkspaceDbPayload(snapshot);
    expect(payload.tabs.version).toBe(4);
    expect(payload.tabs.root).toEqual(snapshot);

    const decoded: unknown = JSON.parse(JSON.stringify(payload));
    const result = hydrateWorkspaceSnapshot(decoded, { vaultPath: VAULT });
    expect(result.source).toBe("v4");
    expect(result.snapshot).toEqual(snapshot);
    expect(result.reasons).toEqual([]);
  });

  it("extracts the v4 snapshot from the envelope and leaves v3 whole", () => {
    const snapshot = v4Snapshot();
    expect(
      readWorkspaceSnapshotPayload(toWorkspaceDbPayload(snapshot)),
    ).toEqual(snapshot);
    const v3 = v3Payload();
    expect(readWorkspaceSnapshotPayload(v3)).toBe(v3);
  });
});

describe("hydrateWorkspaceSnapshot", () => {
  it("migrates a stored v3 payload", () => {
    const result = hydrateWorkspaceSnapshot(v3Payload(), { vaultPath: VAULT });
    expect(result.source).toBe("migrated-v3");
    expect(result.snapshot.version).toBe(4);
    expect(result.snapshot.main).toMatchObject({
      id: "pane-1",
      type: "tabs",
      currentTab: 0,
    });
    expect(result.snapshot.active).toBe("t1");
    expect(result.snapshot.vaultTree?.expandedPaths).toEqual(["notes/deep"]);
  });

  it("accepts a bare v4 snapshot, not only the envelope", () => {
    const result = hydrateWorkspaceSnapshot(v4Snapshot());
    expect(result.source).toBe("v4");
    expect(result.snapshot.active).toBe("tab-a");
  });

  it("recovers to the last-known-good record without throwing", () => {
    const good = toWorkspaceDbPayload(v4Snapshot());
    const result = hydrateWorkspaceSnapshot(
      {
        version: 4,
        main: { id: "broken" },
        left: null,
        right: null,
        active: 1,
      },
      { lastKnownGood: good },
    );
    expect(result.source).toBe("last-known-good");
    expect(result.snapshot).toEqual(v4Snapshot());
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it("recovers a v3 last-known-good record through migration", () => {
    const result = hydrateWorkspaceSnapshot("corrupt bytes", {
      vaultPath: VAULT,
      lastKnownGood: v3Payload(),
    });
    expect(result.source).toBe("last-known-good");
    expect(result.snapshot.active).toBe("t1");
  });

  it("falls back to the default layout for corrupt and unknown payloads", () => {
    const payloads: unknown[] = [
      null,
      undefined,
      42,
      "",
      '{"version":4,"main":',
      [],
      { version: 9, main: {} },
      { version: 4, main: {}, left: {}, right: {}, active: null },
      { version: 3, root: { id: "x" }, tabs: [] },
    ];
    for (const payload of payloads) {
      const result = hydrateWorkspaceSnapshot(payload);
      expect(result.source).toBe("default");
      expect(result.snapshot).toEqual(createDefaultWorkspaceSnapshot());
      expect(result.reasons.length).toBeGreaterThan(0);
    }
  });

  it("uses a registry-backed default factory when one is supplied", () => {
    const custom: WorkspaceSnapshotV4 = {
      ...createDefaultWorkspaceSnapshot(),
      active: "pane-root",
    };
    const result = hydrateWorkspaceSnapshot(undefined, {
      createDefault: () => custom,
    });
    expect(result.source).toBe("default");
    expect(result.snapshot).toBe(custom);
  });

  it("falls back cleanly for duplicate ids and a dangling active leaf", () => {
    const duplicate = v4Snapshot();
    const main = duplicate.main as {
      children: Array<{ children: Array<{ id: string }> }>;
    };
    main.children[1]!.children[0]!.id = "tab-a";
    const dupResult = hydrateWorkspaceSnapshot(duplicate);
    expect(dupResult.source).toBe("default");
    expect(dupResult.snapshot).toEqual(createDefaultWorkspaceSnapshot());
    expect(dupResult.reasons.join(" ")).toContain("tab-a");

    const dangling = v4Snapshot();
    dangling.active = "gone";
    const recovered = hydrateWorkspaceSnapshot(dangling, {
      lastKnownGood: toWorkspaceDbPayload(v4Snapshot()),
    });
    expect(recovered.source).toBe("last-known-good");
    expect(recovered.snapshot).toEqual(v4Snapshot());
  });

  it("normalizes legacy fraction dimensions inside hydration", () => {
    const legacy = v4Snapshot();
    const main = legacy.main as { dimension?: number; children: Array<{ dimension?: number }> };
    main.dimension = 0.5;
    main.children[0]!.dimension = 0.25;
    const result = hydrateWorkspaceSnapshot(legacy);
    expect(result.source).toBe("v4");
    expect(result.snapshot.main.dimension).toBe(50);
    const split = result.snapshot.main as { children: Array<{ dimension?: number }> };
    expect(split.children[0]?.dimension).toBe(25);
    // Percent dimensions and the input remain untouched.
    expect(main.dimension).toBe(0.5);
    expect(hydrateWorkspaceSnapshot(v4Snapshot()).snapshot).toEqual(v4Snapshot());
  });

  it("does not mutate the rejected persisted payload", () => {
    const payload = { version: 4, main: { id: "broken" }, left: null };
    const before = JSON.stringify(payload);
    hydrateWorkspaceSnapshot(payload);
    expect(JSON.stringify(payload)).toBe(before);
  });
});

describe("unchanged v4 hydration", () => {
  it("schedules zero snapshot writes at boot", async () => {
    vi.useFakeTimers();
    let workspaceRef: Workspace | null = null;
    const write = vi.fn(
      async (_snapshot: WorkspaceSnapshotV4, _options: { immediate: boolean }) =>
        undefined,
    );
    const persistence = new WorkspacePersistenceController({
      capture: () => {
        if (!workspaceRef) throw new Error("capture before workspace");
        return workspaceRef.serialize();
      },
      write,
      debounceMs: 1000,
    });
    const workspace = new Workspace({
      views: { isNavigation: () => true },
      persistence,
    });
    workspaceRef = workspace;
    const hostEl = document.createElement("div");
    document.body.append(hostEl);
    try {
      workspace.attachTo(hostEl);
      const result = hydrateWorkspaceSnapshot(
        toWorkspaceDbPayload(v4Snapshot()),
      );
      expect(result.source).toBe("v4");
      workspace.hydrate(result.snapshot);

      await vi.advanceTimersByTimeAsync(5_000);
      expect(write).not.toHaveBeenCalled();
      expect(persistence.isDirty).toBe(false);
      expect(persistence.isScheduled).toBe(false);
      expect(await persistence.flush()).toBe("clean");
      expect(write).not.toHaveBeenCalled();

      // A post-boot layout change still persists on the debounce.
      workspace.handleLayoutChange();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(write).toHaveBeenCalledTimes(1);
      expect(write.mock.calls[0]?.[1]).toEqual({ immediate: false });
    } finally {
      workspace.dispose();
      persistence.dispose();
      hostEl.remove();
      vi.useRealTimers();
    }
  });
});

describe("build-once hydration", () => {
  function makeWorkspace(snapshot: WorkspaceSnapshotV4): Workspace {
    const hostEl = document.createElement("div");
    document.body.append(hostEl);
    const workspace = new Workspace({
      views: { isNavigation: (type) => type !== "file-explorer" },
    });
    workspace.attachTo(hostEl);
    workspace.hydrate(snapshot);
    return workspace;
  }

  it("reproduces the identical layout and pane DOM from a snapshot", () => {
    const snapshot = v4Snapshot();
    const main = snapshot.main as {
      children: Array<{ id: string; currentTab: number; children: unknown[] }>;
    };
    main.children[0]!.children.push({
      id: "tab-a2",
      type: "leaf",
      state: { type: "markdown", state: { path: "notes/a2.md" } },
    });
    main.children[0]!.currentTab = 1;
    snapshot.active = "tab-a2";

    const workspace = makeWorkspace(snapshot);
    try {
      expect(workspace.serialize()).toEqual(snapshot);
      const paneA = workspace.rootSplit.children[0] as WorkspaceTabs;
      expect(paneA.currentTab).toBe(1);
      expect(paneA.leaves.map((leaf) => leaf.id)).toEqual(["tab-a", "tab-a2"]);
      expect(paneA.leaves[0]?.containerEl.hidden).toBe(true);
      expect(paneA.leaves[1]?.containerEl.hidden).toBe(false);
      expect([...paneA.bodyEl.children]).toEqual(
        paneA.leaves.map((leaf) => leaf.containerEl),
      );
      expect([...paneA.innerEl.children]).toEqual(
        paneA.leaves.map((leaf) => leaf.tabHeaderEl),
      );
      expect(workspace.activeLeaf?.id).toBe("tab-a2");
    } finally {
      workspace.dispose();
    }
  });

  it("does not expand a collapsed dock holding the restored active leaf", () => {
    const snapshot = v4Snapshot();
    snapshot.right.children = [
      {
        id: "right-pane",
        type: "tabs",
        currentTab: 0,
        children: [
          {
            id: "right-leaf",
            type: "leaf",
            state: { type: "graph", state: {} },
          },
        ],
      },
    ];
    snapshot.active = "right-leaf";

    const workspace = makeWorkspace(snapshot);
    try {
      expect(workspace.rightSplit.collapsed).toBe(true);
      expect(workspace.activeLeaf?.id).toBe("right-leaf");
      expect(workspace.serialize()).toEqual(snapshot);

      // Interactive activation still expands the dock.
      const tabA = workspace.getLeafById("tab-a");
      const rightLeaf = workspace.getLeafById("right-leaf");
      if (!tabA || !rightLeaf) throw new Error("fixture leaves missing");
      workspace.setActiveLeaf(tabA);
      workspace.setActiveLeaf(rightLeaf);
      expect(workspace.rightSplit.collapsed).toBe(false);
    } finally {
      workspace.dispose();
    }
  });

  it("caps restored leaf history to the persisted window", () => {
    const snapshot = v4Snapshot();
    const entries = Array.from({ length: 25 }, (_, i) => ({ path: `n${i}.md` }));
    const main = snapshot.main as {
      children: Array<{ children: Array<{ state: { state: Record<string, unknown> } }> }>;
    };
    main.children[0]!.children[0]!.state.state = {
      path: "n24.md",
      history: entries,
      historyIndex: 24,
    };

    const workspace = makeWorkspace(snapshot);
    try {
      const leaf = workspace.getLeafById("tab-a");
      if (!leaf) throw new Error("tab-a missing");
      expect(leaf.history.length).toBe(20);
      expect(leaf.history.index).toBe(19);
      expect(leaf.history.current?.path).toBe("n24.md");
      const serialized = leaf.serialize();
      if (serialized.type !== "leaf") throw new Error("expected leaf");
      const persisted = serialized.state.state.history;
      expect(persisted).toHaveLength(20);
      expect(serialized.state.state.historyIndex).toBe(19);
    } finally {
      workspace.dispose();
    }
  });

  it("treats a corrupt negative historyIndex as the latest entry", () => {
    const snapshot = v4Snapshot();
    const entries = Array.from({ length: 25 }, (_, i) => ({ path: `n${i}.md` }));
    const main = snapshot.main as {
      children: Array<{ children: Array<{ state: { state: Record<string, unknown> } }> }>;
    };
    main.children[0]!.children[0]!.state.state = {
      path: "n24.md",
      history: entries,
      historyIndex: -1,
    };

    const workspace = makeWorkspace(snapshot);
    try {
      const leaf = workspace.getLeafById("tab-a");
      if (!leaf) throw new Error("tab-a missing");
      expect(leaf.history.length).toBe(20);
      expect(leaf.history.index).toBe(19);
      expect(leaf.history.current?.path).toBe("n24.md");
    } finally {
      workspace.dispose();
    }
  });

  it("caps live leaf history as new entries are pushed", () => {
    const workspace = makeWorkspace(v4Snapshot());
    try {
      const leaf = workspace.createLeaf("markdown", { path: "start.md" });
      for (let i = 1; i <= 25; i += 1) {
        leaf.setViewState({ state: { path: `n${i}.md` } });
      }
      expect(leaf.history.length).toBe(20);
      expect(leaf.history.current?.path).toBe("n25.md");
    } finally {
      workspace.dispose();
    }
  });

  it("repairs a dangling active leaf through activation on direct hydrate", () => {
    const snapshot = v4Snapshot();
    snapshot.active = "gone";
    const workspace = makeWorkspace(snapshot);
    try {
      expect(workspace.activeLeaf?.id).toBe("tab-a");
      expect(workspace.mostRecentNavigationLeaf?.id).toBe("tab-a");
    } finally {
      workspace.dispose();
    }
  });

  it("keeps horizontal split surgery out of sidedocks", () => {
    const workspace = makeWorkspace(v4Snapshot());
    try {
      const explorer = workspace.getLeafById("explorer");
      const tabA = workspace.getLeafById("tab-a");
      if (!explorer || !tabA) throw new Error("fixture leaves missing");
      const dockTabs = explorer.parent as WorkspaceTabs;
      workspace.splitLeafAt(dockTabs, tabA, "horizontal", false);

      expect(tabA.isInSidedock()).toBe(true);
      const wrap = workspace.leftSplit.children[0] as { direction?: string };
      expect(wrap.direction).toBe("vertical");
      expect(JSON.stringify(workspace.serialize().left)).not.toContain("horizontal");
      expect(workspace.activeLeaf).toBe(tabA);
    } finally {
      workspace.dispose();
    }
  });
});
