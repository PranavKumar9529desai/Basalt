// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentAuthority } from "@workspace/app-api";
import { Workspace } from "../../../features/workspace";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../../../features/editor/runtime";
import {
  clearAppRuntime,
  setAppRuntime,
  type AppRuntimeLike,
} from "../../actions/appRuntimeRef";
import { tabsOfLeaf } from "../../actions/workspaceLeaves";
import { workspaceLayout } from "./workspaceLayout";

const hoisted = vi.hoisted(() => ({
  openNote: vi.fn(),
}));

vi.mock("../../actions/workspaceActions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../actions/workspaceActions")>();
  return { ...actual, openNote: hoisted.openNote };
});

let workspace: Workspace;
let controllers: EditorControllerRegistry;
let controllerStates: Map<
  string,
  { mode: "edit" | "reading"; sourceMode: boolean }
>;

function fakeController(leafId: string) {
  const state = { mode: "reading" as "edit" | "reading", sourceMode: false };
  controllerStates.set(leafId, state);
  return {
    setMode(mode: "edit" | "reading") {
      state.mode = mode;
    },
    setSourceMode(enabled: boolean) {
      state.sourceMode = enabled;
    },
    isSourceMode() {
      return state.sourceMode;
    },
    getView: () => null,
    activeTab: () => ({ viewType: "markdown", path: "a.md", title: "A" }),
  };
}

function setupWorkspace(): void {
  workspace = new Workspace();
  workspace.hydrate({
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        {
          id: "n1",
          type: "leaf",
          state: { type: "markdown", state: { path: "a.md", title: "A" } },
        },
        {
          id: "n2",
          type: "leaf",
          state: { type: "markdown", state: { path: "b.md", title: "B" } },
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 300,
      children: [
        {
          id: "pane-left",
          type: "tabs",
          currentTab: 1,
          children: [
            {
              id: "ex1",
              type: "leaf",
              state: { type: "file-explorer", state: { title: "Files" } },
            },
            {
              id: "bm1",
              type: "leaf",
              state: { type: "bookmarks", state: { title: "Bookmarks" } },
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
      width: 300,
      children: [
        {
          id: "pane-right",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "bl1",
              type: "leaf",
              state: { type: "backlinks", state: { title: "Backlinks" } },
            },
          ],
        },
      ],
    },
    active: "n1",
  });
  controllers = new EditorControllerRegistry();
  installEditorControllerRegistry(controllers);
  controllers.register("n1", fakeController("n1") as never);
  controllers.register("n2", fakeController("n2") as never);
}

beforeEach(() => {
  hoisted.openNote.mockReset();
  controllerStates = new Map();
  setupWorkspace();
  hoisted.openNote.mockImplementation(async (path: string) => {
    const activeTabs = workspace.activeLeaf
      ? tabsOfLeaf(workspace.activeLeaf)
      : null;
    if (!activeTabs) throw new Error("no active pane for test openNote");
    const leaf = workspace.createLeaf("markdown", { path, title: path });
    activeTabs.insertChild(leaf);
    workspace.setActiveLeaf(leaf, { focus: false });
    controllers.register(leaf.id, fakeController(leaf.id) as never);
    return leaf.id;
  });
  setAppRuntime({
    app: {
      documentAuthority: new DocumentAuthority(),
      editorControllers: controllers,
    } as never,
    workspace,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  } satisfies AppRuntimeLike);
});

afterEach(() => {
  installEditorControllerRegistry(null);
  clearAppRuntime();
  workspace.dispose();
});

describe("workspace_layout", () => {
  it("toggles left and right docks through their expand/collapse methods", async () => {
    const result = (await workspaceLayout({
      docks: { left: false, right: true },
    })) as {
      docks: { left: { open: boolean }; right: { open: boolean } };
    };
    expect(workspace.leftSplit.collapsed).toBe(true);
    expect(workspace.rightSplit.collapsed).toBe(false);
    expect(result.docks.left.open).toBe(false);
    expect(result.docks.right.open).toBe(true);
  });

  it("splits one pane into two and reports pane geometry and orientation", async () => {
    const result = (await workspaceLayout({ panes: "split" })) as {
      panes: {
        count: number;
        mode: string;
        splitOrientation: string;
        splitRatio: number;
        geometry: Array<Record<string, unknown>>;
      };
      splitOrientation: string;
    };
    expect(result.panes.count).toBe(2);
    expect(result.panes.mode).toBe("split");
    expect(result.panes.splitOrientation).toBe("horizontal");
    expect(result.splitOrientation).toBe("horizontal");
    expect(result.panes.splitRatio).toBeCloseTo(0.5, 3);
    expect(result.panes.geometry).toHaveLength(2);
    for (const pane of result.panes.geometry) {
      expect(pane).toHaveProperty("paneId");
      expect(pane).toHaveProperty("side", "main");
      expect(pane).toHaveProperty("x");
      expect(pane).toHaveProperty("y");
      expect(pane).toHaveProperty("width");
      expect(pane).toHaveProperty("height");
      expect(pane).toHaveProperty("ratio");
    }
    expect(result.panes.geometry.map((pane) => pane.ratio)).toEqual([0.5, 0.5]);

    const collapsed = (await workspaceLayout({ panes: "single" })) as {
      panes: { count: number; mode: string; splitRatio: number };
      splitOrientation: string;
    };
    expect(collapsed.panes.count).toBe(1);
    expect(collapsed.panes.mode).toBe("single");
    expect(collapsed.splitOrientation).toBe("single");
    expect(collapsed.panes.splitRatio).toBe(1);
  });

  it("opens paths into split panes, applies ratio and drives source modes", async () => {
    const result = (await workspaceLayout({
      panes: "split",
      paths: ["notes/a.md", "notes/b.md"],
      splitRatio: 0.7,
      leftSourceMode: true,
      rightMode: "source",
    })) as {
      opened: Array<{ path: string; tabId: string; paneId: string | null }>;
      panes: {
        count: number;
        splitRatio: number;
        geometry: Array<{ ratio: number }>;
      };
      splitRatio: number;
      sourceMode: {
        left: { sourceMode: boolean; mode: string } | null;
        right: { sourceMode: boolean; mode: string } | null;
      };
    };
    expect(result.opened).toHaveLength(2);
    expect(result.opened.map((entry) => entry.path)).toEqual([
      "notes/a.md",
      "notes/b.md",
    ]);
    expect(result.opened[0]?.paneId).not.toBe(result.opened[1]?.paneId);
    expect(result.panes.splitRatio).toBeCloseTo(0.7, 3);
    expect(result.splitRatio).toBeCloseTo(0.7, 3);
    expect(result.panes.geometry[0]?.ratio).toBeCloseTo(0.7, 3);
    expect(result.panes.geometry[1]?.ratio).toBeCloseTo(0.3, 3);
    expect(result.sourceMode.left).toMatchObject({ sourceMode: true, mode: "edit" });
    expect(result.sourceMode.right).toMatchObject({ sourceMode: true, mode: "edit" });
    for (const entry of result.opened) {
      expect(controllerStates.get(entry.tabId)).toMatchObject({
        mode: "edit",
        sourceMode: true,
      });
    }

    const live = (await workspaceLayout({ rightMode: "live" })) as {
      sourceMode: { right: { sourceMode: boolean } | null };
    };
    expect(live.sourceMode.right?.sourceMode).toBe(false);
    const rightPane = workspace.rightSplit;
    expect(rightPane).toBeDefined();
  });

  it("opens multiple paths into one pane when panes is single", async () => {
    const result = (await workspaceLayout({
      panes: "single",
      paths: ["one.md", "two.md"],
    })) as {
      opened: Array<{ path: string; paneId: string | null }>;
      panes: { count: number };
    };
    expect(result.panes.count).toBe(1);
    expect(result.opened).toHaveLength(2);
    expect(result.opened[0]?.paneId).toBe(result.opened[1]?.paneId);
  });

  it("accepts splitRatio as a percent above one", async () => {
    const result = (await workspaceLayout({
      panes: "split",
      splitRatio: 60,
    })) as { splitRatio: number; panes: { splitRatio: number } };
    expect(result.splitRatio).toBeCloseTo(0.6, 3);
    expect(result.panes.splitRatio).toBeCloseTo(0.6, 3);
  });

  it("rejects invalid arguments and a rightMode without a split", async () => {
    await expect(
      workspaceLayout({ panes: "triple" as never }),
    ).rejects.toThrow(/must be "single" or "split"/);
    await expect(workspaceLayout({ splitRatio: 0 })).rejects.toThrow(
      /splitRatio/,
    );
    await expect(workspaceLayout({ splitRatio: 150 })).rejects.toThrow(
      /splitRatio/,
    );
    await expect(
      workspaceLayout({ docks: { left: "yes" as never } }),
    ).rejects.toThrow(/docks.left/);
    await expect(
      workspaceLayout({ paths: ["  "] }),
    ).rejects.toThrow(/non-empty string/);
    await expect(
      workspaceLayout({ rightMode: "source" }),
    ).rejects.toThrow(/requires two panes/);
  });
});
