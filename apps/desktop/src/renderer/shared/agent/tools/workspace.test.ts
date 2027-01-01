import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DocumentAuthority } from "@workspace/app-api";
import { Workspace } from "../../../features/workspace";
import {
  clearAppRuntime,
  setAppRuntime,
  type AppRuntimeLike,
} from "../../actions/appRuntimeRef";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../../../features/editor/runtime";
import {
  appState,
  editorState,
  listTabs,
  tabActivate,
  tabClose,
} from "./workspace";
import { workspaceChrome } from "./workspaceChrome";

function mockTabsRects(
  workspace: Workspace,
  boxes: Record<string, { x: number; y: number; width: number; height: number }>,
): void {
  workspace.iterateTabs((tabs) => {
    const box = boxes[tabs.id];
    if (!box) return true;
    Object.defineProperty(tabs.containerEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        ...box,
        left: box.x,
        top: box.y,
        right: box.x + box.width,
        bottom: box.y + box.height,
        toJSON: () => ({}),
      }),
    });
    return true;
  });
}

describe("agent workspace tools over the imperative runtime", () => {
  let workspace: Workspace;

  beforeEach(() => {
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
            state: {
              type: "markdown",
              state: { path: "a.md", title: "A" },
            },
          },
          {
            id: "n2",
            type: "leaf",
            pinned: true,
            state: {
              type: "markdown",
              state: { path: "b.md", title: "B" },
            },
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
            currentTab: 0,
            children: [
              {
                id: "ex1",
                type: "leaf",
                state: { type: "file-explorer", state: { title: "Files" } },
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
    const editorControllers = new EditorControllerRegistry();
    installEditorControllerRegistry(editorControllers);
    setAppRuntime({
      app: { editorControllers, documentAuthority: new DocumentAuthority() } as never,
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

  it("app_state reports panes and leaves across main, left and right", () => {
    const state = appState() as {
      panes: number;
      openTabs: number;
      leaves: Array<{ paneId: string; side?: string; tabCount: number }>;
    };
    expect(state.panes).toBe(3);
    expect(state.openTabs).toBe(4);
    expect(state.leaves.map((pane) => pane.side)).toEqual(
      expect.arrayContaining(["main", "left", "right"]),
    );
  });

  it("list_tabs rows carry pane and side per leaf", () => {
    const listed = listTabs({}) as {
      items: Array<{ id: string; paneId: string; side: string; path: string }>;
    };
    expect(listed.items).toHaveLength(4);
    expect(listed.items.find((row) => row.id === "ex1")?.side).toBe("left");
    expect(listed.items.find((row) => row.id === "bl1")?.side).toBe("right");
    expect(listed.items.find((row) => row.id === "n1")).toMatchObject({
      path: "a.md",
      paneId: "pane-main",
      side: "main",
    });
  });

  it("editor_state resolves the active leaf's controller by leaf id", () => {
    const fakeController = (lines: number) =>
      ({
        getView: () => ({
          state: {
            doc: {
              lines,
              length: lines * 10,
              lineAt: () => ({ number: 1, from: 0 }),
            },
            selection: { main: { head: 0 }, ranges: [] },
          },
        }),
        activeTab: () => ({ viewType: "markdown" }),
      }) as never;
    const editorControllers = new EditorControllerRegistry();
    installEditorControllerRegistry(editorControllers);
    setAppRuntime({
      app: { editorControllers, documentAuthority: new DocumentAuthority() } as never,
      workspace,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    } satisfies AppRuntimeLike);
    const off1 = editorControllers.register("n1", fakeController(1));
    const off2 = editorControllers.register("n2", fakeController(2));
    try {
      expect((editorState() as { lines: number }).lines).toBe(1);
      workspace.setActiveLeaf(workspace.getLeafById("n2"), { focus: false });
      const state = editorState() as { lines: number; path: string | null };
      expect(state.lines).toBe(2);
      expect(state.path).toBe("b.md");
    } finally {
      off1.dispose();
      off2.dispose();
    }
  });

  it("tab_activate reveals the leaf and tab_close refuses pinned leaves", () => {
    const activated = tabActivate({ path: "b.md" }) as {
      tabId: string;
      paneId: string;
    };
    expect(activated).toMatchObject({ tabId: "n2", paneId: "pane-main" });
    expect(workspace.activeLeaf?.id).toBe("n2");

    const refused = tabClose({ path: "b.md" }) as { closed: boolean };
    expect(refused.closed).toBe(false);
    expect(workspace.getLeafById("n2")).not.toBeNull();

    const closed = tabClose({ path: "b.md", force: true }) as {
      closed: boolean;
    };
    expect(closed.closed).toBe(true);
    expect(workspace.getLeafById("n2")).toBeNull();
  });

  it("app_state includes per-pane geometry and split ratio/orientation", () => {
    mockTabsRects(workspace, {
      "pane-main": { x: 300, y: 0, width: 700, height: 600 },
      "pane-left": { x: 0, y: 0, width: 300, height: 600 },
      "pane-right": { x: 1000, y: 0, width: 300, height: 600 },
    });

    const single = appState() as {
      splitOrientation: string;
      splitRatio: number;
      leaves: Array<{
        paneId: string;
        side: string;
        x: number;
        y: number;
        width: number;
        height: number;
        ratio: number;
      }>;
    };
    expect(single.splitOrientation).toBe("single");
    expect(single.splitRatio).toBe(1);
    expect(
      single.leaves.find((pane) => pane.paneId === "pane-main"),
    ).toMatchObject({
      side: "main",
      x: 300,
      y: 0,
      width: 700,
      height: 600,
      ratio: 1,
    });
    expect(
      single.leaves.find((pane) => pane.paneId === "pane-left"),
    ).toMatchObject({
      side: "left",
      x: 0,
      y: 0,
      width: 300,
      height: 600,
      ratio: 1,
    });

    const active = workspace.getLeafById("n1")!;
    workspace.splitLeaf(active, "horizontal");
    const split = appState() as {
      splitOrientation: string;
      splitRatio: number;
      leaves: Array<{ paneId: string; side: string; ratio: number }>;
    };
    expect(split.splitOrientation).toBe("horizontal");
    expect(split.splitRatio).toBeCloseTo(0.5, 3);
    const mainPanes = split.leaves.filter((pane) => pane.side === "main");
    expect(mainPanes).toHaveLength(2);
    expect(mainPanes.map((pane) => pane.ratio)).toEqual([0.5, 0.5]);
  });

  it("workspace_chrome reports panes, leaf geometry and split orientation", () => {
    mockTabsRects(workspace, {
      "pane-main": { x: 300, y: 0, width: 700, height: 600 },
      "pane-left": { x: 0, y: 0, width: 300, height: 600 },
      "pane-right": { x: 1000, y: 0, width: 300, height: 600 },
    });
    workspace.attachTo(document.body);

    const chrome = workspaceChrome() as {
      panes: Array<{
        paneId: string;
        side: string;
        x: number;
        y: number;
        width: number;
        height: number;
        ratio: number;
      }>;
      splitOrientation: string;
      splitRatio: number;
      leaves: Array<{
        leafId: string | null;
        paneId: string | null;
        side: string;
        x: number;
        y: number;
        width: number;
        height: number;
        ratio: number;
      }>;
    };
    expect(chrome.splitOrientation).toBe("single");
    expect(chrome.splitRatio).toBe(1);
    expect(chrome.panes).toHaveLength(3);
    expect(chrome.panes.find((pane) => pane.paneId === "pane-main")).toMatchObject({
      side: "main",
      x: 300,
      y: 0,
      width: 700,
      height: 600,
      ratio: 1,
    });
    expect(chrome.panes.find((pane) => pane.paneId === "pane-left")).toMatchObject({
      side: "left",
      x: 0,
      y: 0,
      width: 300,
      height: 600,
      ratio: 1,
    });
    expect(chrome.leaves.find((leaf) => leaf.leafId === "n1")).toMatchObject({
      paneId: "pane-main",
      side: "main",
      x: 300,
      y: 0,
      width: 700,
      height: 600,
      ratio: 1,
    });

    workspace.splitLeaf(workspace.getLeafById("n1")!, "horizontal");
    const splitChrome = workspaceChrome() as {
      splitOrientation: string;
      splitRatio: number;
      panes: Array<{ side: string; ratio: number }>;
    };
    expect(splitChrome.splitOrientation).toBe("horizontal");
    expect(splitChrome.splitRatio).toBeCloseTo(0.5, 3);
    expect(
      splitChrome.panes.filter((pane) => pane.side === "main"),
    ).toHaveLength(2);
  });
});
