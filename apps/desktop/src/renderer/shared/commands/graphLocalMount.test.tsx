import { declareForTest } from "./testUtils";
import { render, waitFor } from "@testing-library/react";
import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Graph } from "../../features/graph";
import { findLeaf, useTabsStore } from "../../features/tabs";
import { workspaceCommandDeclarations } from "./workspaceCommands";
const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

const { services, engine } = vi.hoisted(() => ({
  services: {
    getActiveNote: () => null,
    onActiveNoteChanged: () => () => {},
    findLinkTarget: () => null,
    openNote: vi.fn(),
    revealFolder: vi.fn(),
    vaultPath: "/vault",
    setTabViewState: vi.fn(),
  },
  engine: {
    glRef: { current: null },
    labelRef: { current: null },
    wrapRef: { current: null },
    pathsRef: { current: [] },
    isFolderRef: { current: [] },
    viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: false } },
    hover: null,
    preview: null,
    menu: null,
    loaded: true,
    error: null,
    recolor: vi.fn(),
    refreshDisplay: vi.fn(),
    rebuild: vi.fn(),
    startProgression: vi.fn(),
    startRadialProgression: vi.fn(),
    stopProgression: vi.fn(),
    centerOn: vi.fn(),
    refit: vi.fn(),
    retry: vi.fn(),
    syncCamera: vi.fn(),
    closeMenu: vi.fn(),
    updateForces: vi.fn(),
  },
}));

vi.mock("@workspace/views", () => ({
  useViewServices: () => services,
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
  viewRegistry: { viewTypeForPath: () => "markdown" },
}));
vi.mock("../../features/graph/hooks/use-graph-engine", () => ({
  useGraphEngine: () => engine,
}));
vi.mock("../../features/graph/components/GraphControls", () => ({
  GraphControls: () => null,
}));
vi.mock("../../features/graph/components/GraphContextMenu", () => ({
  GraphContextMenu: () => null,
}));

const GRAPH_TAB = {
  id: "graph-tab",
  path: "view://graph",
  title: "Graph",
  viewType: "graph",
};

describe("Graph local-root intent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTabsStore.getState().reset();
    declareForTest(workspaceCommandDeclarations());
  });

  it("opens a local graph tab with initial viewState without clobbering existing graph tabs", async () => {
    useTabsStore
      .getState()
      .openTab({ path: "notes/Alpha.md", viewType: "markdown" });
    expect(commandService.execute("graph:open-local")).toBe(true);

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    const activeTab = leaf?.tabGroup.activeTabId
      ? state.tabs[leaf.tabGroup.activeTabId]
      : undefined;
    expect(activeTab?.viewType).toBe("graph");
    expect(activeTab?.viewState).toEqual({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
    });

    const { unmount } = render(
      <Graph tab={activeTab ?? GRAPH_TAB} paneId="graph-pane" />,
    );
    await waitFor(() => expect(services.setTabViewState).not.toHaveBeenCalled());
    unmount();
    expect(services.setTabViewState).toHaveBeenCalledWith(
      activeTab?.id,
      expect.objectContaining({
        type: "graph",
        local: true,
        localRoot: "notes/Alpha.md",
      }),
    );
  });
});
