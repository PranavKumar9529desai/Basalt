import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEDOCK_WIDTH,
  WORKSPACE_SNAPSHOT_VERSION,
  type WorkspaceSnapshotV5,
} from "./schema";
import { isWorkspaceSnapshotV5, validateWorkspaceSnapshot } from "./validate";

function leaf(id: string, type = "markdown", pinned = false) {
  return {
    id,
    type: "leaf" as const,
    pinned,
    state: { type, state: { path: `notes/${id}.md` } },
  };
}

function validSnapshot(): WorkspaceSnapshotV5 {
  return {
    version: WORKSPACE_SNAPSHOT_VERSION,
    main: {
      id: "main-split",
      type: "split",
      direction: "horizontal",
      dimension: 1,
      children: [
        {
          id: "pane-a",
          type: "tabs",
          currentTab: 1,
          stacked: true,
          children: [leaf("a1"), leaf("a2", "canvas", true)],
        },
        {
          id: "pane-b",
          type: "tabs",
          dimension: 0.4,
          currentTab: 0,
          children: [leaf("b1")],
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 320,
      children: [
        {
          id: "left-pane",
          type: "tabs",
          currentTab: 0,
          children: [leaf("fl", "file-explorer")],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: DEFAULT_SIDEDOCK_WIDTH,
      children: [],
    },
    active: "a2",
    openFolders: ["notes", "archive"],
  };
}

describe("validateWorkspaceSnapshot (v5)", () => {
  it("accepts a clean v5 snapshot", () => {
    const result = validateWorkspaceSnapshot(validSnapshot());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot).toEqual(validSnapshot());
  });

  it("round-trips through JSON unchanged", () => {
    const snapshot = validSnapshot();
    const decoded: unknown = JSON.parse(JSON.stringify(snapshot));
    const result = validateWorkspaceSnapshot(decoded);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot).toEqual(snapshot);
  });

  it("rejects non-v5 versions including v4", () => {
    for (const version of [1, 2, 3, 4, 6, "5", undefined]) {
      const result = validateWorkspaceSnapshot({
        ...validSnapshot(),
        version,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain("version");
    }
  });

  it("rejects banned legacy duplicate fields on v5 snapshots", () => {
    const withVaultTree = {
      ...validSnapshot(),
      vaultTree: { expandedPaths: ["notes"], sortOrder: "name-asc" },
    };
    const r1 = validateWorkspaceSnapshot(withVaultTree);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toContain("vaultTree");

    const withExpanded = {
      ...validSnapshot(),
      treeExpandedFolders: ["notes"],
    };
    const r2 = validateWorkspaceSnapshot(withExpanded);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toContain("treeExpandedFolders");

  });

  it("accepts canonical v5 recentFiles and rejects a malformed list", () => {
    const withRecents = { ...validSnapshot(), recentFiles: ["a.md", "b.md"] };
    const accepted = validateWorkspaceSnapshot(withRecents);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.snapshot.recentFiles).toEqual(["a.md", "b.md"]);

    const bad = { ...validSnapshot(), recentFiles: ["a.md", 3] };
    const rejected = validateWorkspaceSnapshot(bad);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reason).toContain("recentFiles");
  });

  it("rejects a truncated snapshot", () => {
    const { left: _left, ...truncated } = validSnapshot();
    expect(isWorkspaceSnapshotV5(truncated)).toBe(false);
  });

  it("rejects a currentTab outside the leaf list", () => {
    const snapshot = validSnapshot();
    const pane = snapshot.main as { children: Array<{ currentTab: number }> };
    pane.children[1].currentTab = 3;
    const result = validateWorkspaceSnapshot(snapshot);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("currentTab");
  });

  it("accepts an empty pane at currentTab 0 and rejects a higher index", () => {
    const empty = createEmpty();
    expect(validateWorkspaceSnapshot(empty).ok).toBe(true);
    (empty.main as { currentTab: number }).currentTab = 1;
    expect(validateWorkspaceSnapshot(empty).ok).toBe(false);
  });

  it("rejects non-finite dimensions and widths", () => {
    const snapshot = validSnapshot();
    (snapshot.main as { dimension: number }).dimension =
      Number.POSITIVE_INFINITY;
    expect(validateWorkspaceSnapshot(snapshot).ok).toBe(false);

    const badWidth = validSnapshot();
    badWidth.left.width = Number.NaN;
    expect(validateWorkspaceSnapshot(badWidth).ok).toBe(false);

    const badSection = validSnapshot();
    (
      badSection.main as { children: Array<{ dimension?: number }> }
    ).children[1].dimension = Number.NEGATIVE_INFINITY;
    expect(validateWorkspaceSnapshot(badSection).ok).toBe(false);
  });

  it("rejects a malformed leaf view state", () => {
    const snapshot = validSnapshot();
    const pane = snapshot.main as {
      children: Array<{ children: Array<{ state?: unknown }> }>;
    };
    pane.children[0].children[0].state = { type: "markdown", state: [] };
    expect(validateWorkspaceSnapshot(snapshot).ok).toBe(false);

    const noType = validSnapshot();
    const typed = noType.main as {
      children: Array<{ children: Array<{ state?: unknown }> }>;
    };
    typed.children[0].children[0].state = { state: {} };
    expect(validateWorkspaceSnapshot(noType).ok).toBe(false);
  });

  it("rejects a leaf placed directly under a split", () => {
    const snapshot = validSnapshot();
    (snapshot.main as { children: unknown[] }).children = [leaf("orphan")];
    expect(validateWorkspaceSnapshot(snapshot).ok).toBe(false);
  });

  it("rejects a horizontal split inside a sidedock", () => {
    const snapshot = validSnapshot();
    snapshot.left.children = [
      {
        id: "bad-dock-split",
        type: "split",
        direction: "horizontal",
        children: [],
      },
    ];
    const result = validateWorkspaceSnapshot(snapshot);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("horizontal");
  });

  it("rejects duplicate leaf, pane, and cross-tree ids", () => {
    const dupLeaf = validSnapshot();
    const pane = dupLeaf.main as {
      children: Array<{ children: Array<{ id: string }> }>;
    };
    pane.children[1].children[0]!.id = "a1";
    const leafResult = validateWorkspaceSnapshot(dupLeaf);
    expect(leafResult.ok).toBe(false);
    if (!leafResult.ok) expect(leafResult.reason).toContain("a1");

    const dupPane = validSnapshot();
    const panes = dupPane.main as { children: Array<{ id: string }> };
    panes.children[1]!.id = "pane-a";
    expect(validateWorkspaceSnapshot(dupPane).ok).toBe(false);

    const dupCrossTree = validSnapshot();
    dupCrossTree.left.children = [
      {
        id: "left-pane",
        type: "tabs",
        currentTab: 0,
        children: [leaf("a2")],
      },
    ];
    expect(validateWorkspaceSnapshot(dupCrossTree).ok).toBe(false);
  });

  it("rejects a dangling active id and an active id naming a pane", () => {
    const dangling = validSnapshot();
    dangling.active = "missing-leaf";
    const result = validateWorkspaceSnapshot(dangling);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("missing-leaf");

    const paneActive = validSnapshot();
    paneActive.active = "pane-a";
    expect(validateWorkspaceSnapshot(paneActive).ok).toBe(false);
  });

  it("rejects an invalid active id and malformed openFolders", () => {
    const badActive = validSnapshot();
    (badActive as { active: unknown }).active = 42;
    expect(validateWorkspaceSnapshot(badActive).ok).toBe(false);

    const badFolders = validSnapshot();
    (badFolders as { openFolders: unknown }).openFolders = "notes";
    expect(validateWorkspaceSnapshot(badFolders).ok).toBe(false);
  });

  it("never throws for hostile payloads", () => {
    const payloads: unknown[] = [
      null,
      42,
      "truncated",
      [],
      {},
      { version: 5 },
      { version: 5, main: {}, left: {}, right: {}, active: null },
    ];
    for (const payload of payloads) {
      expect(() => validateWorkspaceSnapshot(payload)).not.toThrow();
      expect(validateWorkspaceSnapshot(payload).ok).toBe(false);
    }
  });
});

function createEmpty(): WorkspaceSnapshotV5 {
  return {
    version: WORKSPACE_SNAPSHOT_VERSION,
    main: { id: "pane-root", type: "tabs", currentTab: 0, children: [] },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: DEFAULT_SIDEDOCK_WIDTH,
      children: [],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: DEFAULT_SIDEDOCK_WIDTH,
      children: [],
    },
    active: null,
  };
}
