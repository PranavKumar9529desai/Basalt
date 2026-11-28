import { declareForTest } from "./testUtils";
import { render, waitFor } from "@testing-library/react";
import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Graph, useGraphControlsStore } from "../../features/graph";
import { useTabsStore } from "../../features/tabs";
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
    getGraphState: () => ({ query: "", localDepth: 2, controlsOpen: false }),
    persistGraphState: vi.fn(),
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
  viewStateRegistry: { harvest: () => undefined },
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
    useGraphControlsStore.getState().resetControls();
    declareForTest(workspaceCommandDeclarations());
  });

  it("keeps graph:open-local's root after the leaf restores its saved state", async () => {
    useTabsStore
      .getState()
      .openTab({ path: "notes/Alpha.md", viewType: "markdown" });
    expect(commandService.execute("graph:open-local")).toBe(true);

    render(<Graph tab={GRAPH_TAB} paneId="graph-pane" />);

    await waitFor(() =>
      expect(useGraphControlsStore.getState().local).toBe(true),
    );
    expect(useGraphControlsStore.getState().localRoot).toBe("notes/Alpha.md");
  });
});
