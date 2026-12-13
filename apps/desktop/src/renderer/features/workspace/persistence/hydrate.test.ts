import { describe, expect, it } from "vitest";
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
      dimension: 1,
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

  it("does not mutate the rejected persisted payload", () => {
    const payload = { version: 4, main: { id: "broken" }, left: null };
    const before = JSON.stringify(payload);
    hydrateWorkspaceSnapshot(payload);
    expect(JSON.stringify(payload)).toBe(before);
  });
});
