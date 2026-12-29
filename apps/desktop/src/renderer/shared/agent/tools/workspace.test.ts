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
});
