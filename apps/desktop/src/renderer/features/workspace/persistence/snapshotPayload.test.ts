import { describe, expect, it } from "vitest";
import type {
  SerializedWorkspaceNode,
  WorkspaceSnapshotV5,
} from "./schema";
import {
  buildWorkspaceSavePayload,
  harvestFileViewStates,
  isPersistablePath,
  normalizeNodeDimensions,
  normalizeSnapshotDimensions,
  saveWorkspaceSnapshot,
  type WorkspaceLeaves,
  type WorkspaceSaveTransport,
} from "./snapshotPayload";

function makeSnapshot(): WorkspaceSnapshotV5 {
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      dimension: 0.5,
      children: [
        {
          id: "leaf-a",
          type: "leaf",
          state: { type: "markdown", state: { path: "a.md" } },
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 280,
      children: [
        {
          id: "left-tabs",
          type: "tabs",
          currentTab: 0,
          dimension: 1,
          children: [],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 300,
      children: [],
    },
    active: "leaf-a",
    openFolders: ["notes"],
  };
}

describe("isPersistablePath", () => {
  it("accepts vault-relative note paths", () => {
    expect(isPersistablePath("notes/a.md")).toBe(true);
    expect(isPersistablePath("a.md")).toBe(true);
  });

  it("rejects empty, synthetic, and non-string paths", () => {
    expect(isPersistablePath("")).toBe(false);
    expect(isPersistablePath("view://empty")).toBe(false);
    expect(isPersistablePath("folder://notes")).toBe(false);
    expect(isPersistablePath(null)).toBe(false);
    expect(isPersistablePath(undefined)).toBe(false);
    expect(isPersistablePath(42)).toBe(false);
  });
});

describe("normalizeNodeDimensions", () => {
  it("rescales a fractional tabs dimension to percent", () => {
    const node: SerializedWorkspaceNode = {
      id: "tabs",
      type: "tabs",
      currentTab: 0,
      dimension: 0.5,
      children: [],
    };
    const normalized = normalizeNodeDimensions(node);
    expect(normalized.dimension).toBe(50);
    expect(node.dimension).toBe(0.5);
  });

  it("keeps percent dimensions and returns the same tabs node", () => {
    const node: SerializedWorkspaceNode = {
      id: "tabs",
      type: "tabs",
      currentTab: 0,
      dimension: 40,
      children: [],
    };
    expect(normalizeNodeDimensions(node)).toBe(node);
  });

  it("recurses into split children", () => {
    const node: SerializedWorkspaceNode = {
      id: "split",
      type: "split",
      direction: "horizontal",
      dimension: 0.25,
      children: [
        {
          id: "child",
          type: "tabs",
          currentTab: 0,
          dimension: 0.75,
          children: [],
        },
      ],
    };
    const normalized = normalizeNodeDimensions(node);
    expect(normalized.dimension).toBe(25);
    if (normalized.type !== "split") throw new Error("expected split");
    expect(normalized.children[0]?.dimension).toBe(75);
  });
});

describe("normalizeSnapshotDimensions", () => {
  it("normalizes the main pane and both docks", () => {
    const snapshot = makeSnapshot();
    const normalized = normalizeSnapshotDimensions(snapshot);
    expect(normalized.main.dimension).toBe(50);
    expect(normalized.left.children[0]?.dimension).toBe(100);
    expect(normalized.right).toEqual(snapshot.right);
    expect(normalized.openFolders).toBe(snapshot.openFolders);
    // The input snapshot is untouched.
    expect(snapshot.main.dimension).toBe(0.5);
  });
});

describe("harvestFileViewStates", () => {
  const workspace: WorkspaceLeaves = {
    getAllLeaves: () => [
      { id: "tab-note", state: { path: "notes/a.md" } },
      { id: "tab-view", state: { path: "view://empty" } },
      { id: "tab-folder", state: { path: "folder://notes" } },
      { id: "tab-missing", state: {} },
    ],
  };

  it("maps live view state rows to persistable leaf paths", () => {
    const rows = harvestFileViewStates(workspace, {
      harvestAll: () => ({
        "tab-note": { scroll: 120, cursor: 4 },
        "tab-view": { ignored: true },
        "tab-folder": { ignored: true },
      }),
    });
    expect(rows).toEqual([
      { path: "notes/a.md", state: '{"scroll":120,"cursor":4}' },
    ]);
  });

  it("seeds drained pending rows first so live harvested state takes precedence", () => {
    const rows = harvestFileViewStates(workspace, {
      harvestAll: () => ({
        "tab-note": { scroll: 9 },
      }),
      drainPendingFileStates: () => [
        { path: "notes/a.md", state: '{"scroll":1}' },
        { path: "notes/closed.md", state: '{"scroll":2}' },
        { path: "view://empty", state: '{"ignored":true}' },
      ],
    });
    expect(rows).toEqual([
      { path: "notes/a.md", state: '{"scroll":9}' },
      { path: "notes/closed.md", state: '{"scroll":2}' },
    ]);
  });

  it("skips states without a matching persistable leaf and non-object states", () => {
    const rows = harvestFileViewStates(workspace, {
      harvestAll: () => ({
        "tab-note": 7,
        "tab-missing": { scroll: 1 },
        "tab-unknown": { scroll: 2 },
      }),
    });
    expect(rows).toEqual([]);
  });
});

describe("buildWorkspaceSavePayload", () => {
  it("wraps the clean v5 snapshot without legacy outer duplicates", () => {
    const snapshot = makeSnapshot();
    const payload = buildWorkspaceSavePayload({
      snapshot,
      pinnedCommands: ["app:open-settings"],
      commandRecents: ["workspace:quick-switcher", "unknown:command"],
      openFolders: new Set(["notes", "archive"]),
      recentFiles: ["notes/a.md", "notes/b.md"],
      recentTemplates: ["meeting.md"],
    });

    expect(payload.snapshot.version).toBe(1);
    expect(payload.snapshot.tabs.version).toBe(5);
    expect(payload.snapshot.tabs.root).toEqual({
      ...snapshot,
      openFolders: ["notes", "archive"],
      recentFiles: ["notes/a.md", "notes/b.md"],
    });
    expect(payload.snapshot.pinnedCommands).toEqual(["app:open-settings"]);
    expect(payload.snapshot.commandRecents).toEqual([
      "workspace:quick-switcher",
      "unknown:command",
    ]);
    expect("treeExpandedFolders" in payload.snapshot).toBe(false);
    expect("recentFiles" in payload.snapshot).toBe(false);
    expect("vaultTree" in payload.snapshot.tabs.root).toBe(false);
    expect(payload.snapshot.recentTemplates).toEqual(["meeting.md"]);
    expect(payload.file_view_states).toEqual([]);
  });

  it("dedupes harvested file view states by path keeping the last row", () => {
    const payload = buildWorkspaceSavePayload({
      snapshot: makeSnapshot(),
      pinnedCommands: [],
      commandRecents: [],
      openFolders: [],
      recentFiles: [],
      recentTemplates: [],
      harvestedFileViewStates: [
        { path: "a.md", state: '{"scroll":1}' },
        { path: "b.md", state: '{"scroll":2}' },
        { path: "a.md", state: '{"scroll":9}' },
      ],
    });

    expect(payload.file_view_states).toEqual([
      { path: "a.md", state: '{"scroll":9}' },
      { path: "b.md", state: '{"scroll":2}' },
    ]);
  });
});

describe("saveWorkspaceSnapshot", () => {
  it("harvests live and pending state and writes one save_workspace_state query", async () => {
    const calls: Array<{ endpoint: string; args?: Record<string, unknown> }> =
      [];
    const transport: WorkspaceSaveTransport = {
      send: async (endpoint, args) => {
        calls.push({ endpoint, args });
        return { ok: true, value: {} };
      },
    };
    const workspace: WorkspaceLeaves = {
      getAllLeaves: () => [{ id: "tab-note", state: { path: "a.md" } }],
    };
    const snapshot = makeSnapshot();

    await saveWorkspaceSnapshot({
      transport,
      workspace,
      snapshot,
      immediate: true,
      state: {
        pinnedCommands: ["app:open-settings"],
        commandRecents: ["editor:save", "disabled:command"],
        openFolders: ["notes"],
        recentFiles: ["a.md"],
        recentTemplates: [],
      },
      viewStates: {
        harvestAll: () => ({ "tab-note": { scroll: 3 } }),
        drainPendingFileStates: () => [
          { path: "a.md", state: '{"scroll":1}' },
          { path: "b.md", state: '{"scroll":4}' },
        ],
      },
    });

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.endpoint).toBe("save_workspace_state");
    expect(call!.args?.immediate).toBe(true);
    const saved = call!.args?.snapshot as {
      version: number;
      tabs: { version: number; root: WorkspaceSnapshotV5 };
      pinnedCommands: string[];
      commandRecents: string[];
    };
    expect(saved.version).toBe(1);
    expect(saved.tabs.version).toBe(5);
    expect(saved.tabs.root).toEqual({
      ...snapshot,
      openFolders: ["notes"],
      recentFiles: ["a.md"],
    });
    expect(saved.pinnedCommands).toEqual(["app:open-settings"]);
    expect(saved.commandRecents).toEqual(["editor:save", "disabled:command"]);
    expect("treeExpandedFolders" in saved).toBe(false);
    expect("recentFiles" in saved).toBe(false);
    expect(call!.args?.file_view_states).toEqual([
      { path: "a.md", state: '{"scroll":3}' },
      { path: "b.md", state: '{"scroll":4}' },
    ]);
  });

  it("embeds harvested live state onto matching snapshot leaves without mutating input", async () => {
    const calls: Array<{ endpoint: string; args?: Record<string, unknown> }> =
      [];
    const transport: WorkspaceSaveTransport = {
      send: async (endpoint, args) => {
        calls.push({ endpoint, args });
        return { ok: true, value: {} };
      },
    };
    const snapshot = makeSnapshot();
    snapshot.main = {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        {
          id: "leaf-graph",
          type: "leaf",
          state: { type: "graph", state: { path: "view://graph" } },
        },
      ],
    };

    await saveWorkspaceSnapshot({
      transport,
      workspace: {
        getAllLeaves: () => [{ id: "leaf-graph", state: { path: "view://graph" } }],
      },
      snapshot,
      immediate: false,
      state: {
        pinnedCommands: [],
        commandRecents: [],
        openFolders: [],
        recentFiles: [],
        recentTemplates: [],
      },
      viewStates: {
        harvestAll: () => ({ "leaf-graph": { type: "graph", local: true } }),
      },
    });

    const saved = calls[0]!.args?.snapshot as {
      tabs: { root: WorkspaceSnapshotV5 };
    };
    expect(saved.tabs.root).not.toBe(snapshot);
    expect(saved.tabs.root.main.type).toBe("tabs");
    if (saved.tabs.root.main.type === "tabs") {
      expect(saved.tabs.root.main.children[0]?.state.state.viewState).toEqual({
        type: "graph",
        local: true,
      });
    }
    if (snapshot.main.type === "tabs") {
      expect(snapshot.main.children[0]?.state.state.viewState).toBeUndefined();
    }
    expect(calls[0]!.args?.file_view_states).toEqual([]);
  });

  it("restores drained pending rows when save_workspace_state fails", async () => {
    const pending = new Map<string, unknown>([
      ["closed.md", { type: "markdown", scroll: { top: 77 } }],
    ]);
    const transport: WorkspaceSaveTransport = {
      send: async () => ({ ok: false, error: { message: "disk full" } }),
    };

    await expect(
      saveWorkspaceSnapshot({
        transport,
        workspace: { getAllLeaves: () => [] },
        snapshot: makeSnapshot(),
        immediate: true,
        state: {
          pinnedCommands: [],
          commandRecents: [],
          openFolders: [],
          recentFiles: [],
          recentTemplates: [],
        },
        viewStates: {
          harvestAll: () => ({}),
          drainPendingFileStates: () => {
            const rows = Array.from(pending.entries()).map(([path, state]) => ({
              path,
              state: JSON.stringify(state),
            }));
            pending.clear();
            return rows;
          },
          getPendingFileState: (path) => pending.get(path),
          recordFileState: (path, state) => {
            pending.set(path, state);
          },
        },
      }),
    ).rejects.toThrow("disk full");

    expect(pending.get("closed.md")).toEqual({
      type: "markdown",
      scroll: { top: 77 },
    });
  });
});
