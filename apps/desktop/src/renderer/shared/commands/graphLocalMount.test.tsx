import {
  declareForTest,
  getTestWorkspace,
  openActiveNote,
  resetTestWorkspace,
} from "./testUtils";
import { Suspense } from "react";
import { render, waitFor } from "@testing-library/react";
import { ViewStateRegistry } from "@workspace/app-api";
import { commandService } from "@workspace/commands/pure";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Graph } from "../../features/graph";
import { leafToTabModel } from "../actions/workspaceLeaves";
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

const { services, viewStates, engine } = vi.hoisted(() => ({
  viewStates: { current: null as unknown },
  services: {
    getActiveNote: () => null,
    onActiveNoteChanged: () => () => {},
    findLinkTarget: () => null,
    openNote: vi.fn(),
    revealFolder: vi.fn(),
    vaultPath: "/vault",
    viewStates: null as unknown,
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

vi.mock("@workspace/views/react", () => ({
  useViewServices: () => services,
}));
vi.mock("@workspace/views", () => ({
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
  viewRegistry: { viewTypeForPath: () => "markdown" },
  getViewTransport: () => ({}),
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
    const registry = new ViewStateRegistry();
    viewStates.current = registry;
    services.viewStates = registry;
    resetTestWorkspace();
    declareForTest(workspaceCommandDeclarations());
  });

  it("opens a local graph tab with initial viewState without clobbering existing graph tabs", async () => {
    openActiveNote("notes/Alpha.md");
    expect(commandService.execute("graph:open-local")).toBe(true);

    const activeLeaf = getTestWorkspace().activeLeaf;
    const activeTab = activeLeaf ? leafToTabModel(activeLeaf) : undefined;
    expect(activeTab?.viewType).toBe("graph");
    expect(activeTab?.viewState).toEqual({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
    });

    const registry = viewStates.current as ViewStateRegistry;
    const view = render(
      <Suspense fallback={null}>
        <Graph tab={activeTab ?? GRAPH_TAB} leafId="leaf-graph" />
      </Suspense>,
    );
    await view.findByLabelText("Graph settings");
    await waitFor(() => expect(registry.size).toBe(1));
    expect(registry.harvest(activeTab!.id)).toEqual(
      expect.objectContaining({
        type: "graph",
        local: true,
        localRoot: "notes/Alpha.md",
      }),
    );
    view.unmount();
    expect(registry.size).toBe(0);
    expect(registry.harvest(activeTab!.id)).toBeUndefined();
  });
});
