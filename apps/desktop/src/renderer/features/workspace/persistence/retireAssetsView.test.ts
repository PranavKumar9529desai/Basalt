import { describe, expect, it } from "vitest";
import { hydrateWorkspaceSnapshot } from "./hydrate";
import { retireAssetsView } from "./retireAssetsView";
import type { WorkspaceSnapshotV5 } from "./schema";

function leaf(id: string, type: string) {
  return { id, type: "leaf" as const, state: { type, state: {} } };
}

function baseSnapshot(): WorkspaceSnapshotV5 {
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [leaf("md-1", "markdown")],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 280,
      children: [
        {
          id: "pane-left",
          type: "tabs",
          currentTab: 0,
          children: [leaf("files-1", "file-explorer")],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 300,
      children: [],
    },
    active: "md-1",
  };
}

describe("retireAssetsView", () => {
  it("drops an assets-only dock tab and collapses the empty dock", () => {
    const snapshot = baseSnapshot();
    snapshot.right.children = [
      {
        id: "pane-right",
        type: "tabs",
        currentTab: 0,
        children: [leaf("assets-1", "assets")],
      },
    ];
    snapshot.active = "assets-1";

    const next = retireAssetsView(snapshot);

    expect(next.right.children).toEqual([]);
    expect(next.right.collapsed).toBe(true);
    expect(next.active).toBeNull();
    expect(next.left).toBe(snapshot.left);
    expect(next.main).toBe(snapshot.main);
  });

  it("repairs currentTab and active when the active assets tab is removed", () => {
    const snapshot = baseSnapshot();
    snapshot.right.children = [
      {
        id: "pane-right",
        type: "tabs",
        currentTab: 1,
        children: [
          leaf("tags-1", "tags"),
          leaf("assets-1", "assets"),
          leaf("backlinks-1", "backlinks"),
        ],
      },
    ];
    snapshot.active = "assets-1";

    const next = retireAssetsView(snapshot);
    const pane = next.right.children[0];
    expect(pane).toMatchObject({
      type: "tabs",
      currentTab: 1,
      children: [{ id: "tags-1" }, { id: "backlinks-1" }],
    });
    expect(next.active).toBeNull();
    expect(next.right.collapsed).toBe(false);
  });

  it("removes assets tabs from split panes and keeps the rest of the split", () => {
    const snapshot = baseSnapshot();
    snapshot.main = {
      id: "main-split",
      type: "split",
      direction: "horizontal",
      children: [
        {
          id: "pane-main",
          type: "tabs",
          currentTab: 0,
          children: [leaf("md-1", "markdown")],
        },
        {
          id: "pane-assets",
          type: "tabs",
          currentTab: 0,
          children: [leaf("assets-2", "assets")],
        },
      ],
    };
    snapshot.active = "md-1";

    const next = retireAssetsView(snapshot);
    expect(next.main).toMatchObject({
      type: "split",
      children: [{ id: "pane-main" }],
    });
  });

  it("is a no-op when no assets leaf exists", () => {
    const snapshot = baseSnapshot();
    expect(retireAssetsView(snapshot)).toBe(snapshot);
  });

  it("runs during workspace hydration for persisted snapshots", () => {
    const snapshot = baseSnapshot();
    snapshot.right.children = [
      {
        id: "pane-right",
        type: "tabs",
        currentTab: 0,
        children: [leaf("assets-1", "assets")],
      },
    ];
    const result = hydrateWorkspaceSnapshot(snapshot);
    expect(result.source).toBe("v5");
    expect(result.snapshot.right.children).toEqual([]);
    expect(result.snapshot.right.collapsed).toBe(true);
  });
});
