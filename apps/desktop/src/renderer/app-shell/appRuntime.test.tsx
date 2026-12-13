import { viewRegistry } from "@workspace/views";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoreTransport } from "../shared/app";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import { createAppRuntime, type AppRuntime } from "./appRuntime";

interface RecordedQuery {
  endpoint: string;
  args?: Record<string, unknown>;
}

function fakeTransport(): CoreTransport & { queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];
  return {
    queries,
    query: vi.fn(async (endpoint: string, args?: Record<string, unknown>) => {
      queries.push({ endpoint, args });
      return {};
    }),
    bulk: vi.fn(async () => new Uint8Array()),
    host: vi.fn(async () => ({})),
    listen: vi.fn(async () => () => {}),
  } as unknown as CoreTransport & { queries: RecordedQuery[] };
}

const V3_FIXTURE = {
  tabs: {
    version: 3,
    tabs: [
      {
        id: "t1",
        path: "a.md",
        title: "A",
        viewType: "markdown",
        isPinned: true,
      },
      { id: "t2", path: "b.md", title: "B", viewType: "markdown" },
    ],
    root: {
      id: "root",
      type: "split",
      orientation: "horizontal",
      children: [
        {
          id: "pane-1",
          type: "leaf",
          size: 1,
          tabGroup: { tabIds: ["t1", "t2"], activeTabId: "t2" },
        },
      ],
    },
    activePaneId: "pane-1",
    docks: {
      left: {
        collapsed: false,
        width: 280,
        tabs: {
          dt1: { viewType: "file-explorer", pinned: false, state: {} },
        },
        groups: [{ id: "g1", tabIds: ["dt1"], activeTabId: "dt1" }],
      },
      right: { collapsed: true, width: 300, tabs: {}, groups: [] },
    },
  },
};

let runtime: AppRuntime | null = null;

afterEach(() => {
  runtime?.dispose();
  runtime = null;
  viewRegistry.unregister("test-view");
});

describe("createAppRuntime", () => {
  it("registers the runtime and hydrates a v3 vault through migration", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", transport });
    expect(getAppRuntime()).toBe(runtime);

    const source = runtime.hydrate(V3_FIXTURE);
    expect(source).toBe("migrated-v3");

    const workspace = runtime.workspace;
    expect(workspace.layoutReady).toBe(true);
    const leaves = workspace.getAllLeaves();
    expect(leaves.map((leaf) => leaf.id)).toEqual(
      expect.arrayContaining(["t1", "t2", "dt1"]),
    );
    const note = workspace.getLeafById("t2");
    expect(note?.state.path).toBe("b.md");
    expect(workspace.getLeafById("t1")?.pinned).toBe(true);
    const explorer = workspace.getLeafById("dt1");
    expect(explorer?.viewType).toBe("file-explorer");
    expect(explorer?.isInSidedock()).toBe(true);
    expect(workspace.leftSplit.collapsed).toBe(false);
    expect(workspace.rightSplit.collapsed).toBe(true);
    // v3 pane fractions (size: 1) become v4 percents, not a 1% flex basis.
    const serialized = workspace.serialize();
    expect(serialized.main.type).toBe("tabs");
    if (serialized.main.type === "tabs") {
      expect(serialized.main.dimension).toBe(100);
    }
  });

  it("holds persistence writes until hydration commits", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", transport });

    runtime.persistence.schedule();
    await expect(runtime.flush()).resolves.toBe("clean");
    expect(
      transport.queries.filter((q) => q.endpoint === "save_workspace_state"),
    ).toHaveLength(0);

    runtime.hydrate(V3_FIXTURE);
    await expect(runtime.flush()).resolves.toBe("written");
    const saves = transport.queries.filter(
      (q) => q.endpoint === "save_workspace_state",
    );
    expect(saves).toHaveLength(1);
    expect(saves[0]!.args?.immediate).toBe(true);
    const snapshot = saves[0]!.args?.snapshot as {
      tabs: { version: number; root: { version: number } };
    };
    expect(snapshot.tabs.version).toBe(4);
    expect(snapshot.tabs.root.version).toBe(4);
  });

  it("registers built-in views on app.views with navigation flags", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", transport });

    for (const type of [
      "markdown",
      "canvas",
      "graph",
      "base",
      "kanban",
      "asset",
      "calendar",
    ]) {
      expect(runtime.app.views.get(type)?.navigation, type).toBe(true);
    }
    for (const type of [
      "file-explorer",
      "backlinks",
      "outgoing-links",
      "daily-calendar",
      "bookmarks",
      "search",
      "tags",
    ]) {
      expect(runtime.app.views.get(type)?.navigation, type).toBe(false);
    }
    expect(runtime.app.views.get("markdown")?.component).toBeDefined();
  });

  it("adapts a leaf to legacy ViewProps through the registered wrapper", () => {
    const seen: Array<Record<string, unknown>> = [];
    viewRegistry.register({
      type: "test-view",
      name: "Test view",
      component: ((props: Record<string, unknown>) => {
        seen.push(props);
        return null;
      }) as never,
    });

    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", transport });
    runtime.hydrate(V3_FIXTURE);

    const leaf = runtime.workspace.getLeaf({
      viewType: "test-view",
      state: { path: "x.md", title: "X" },
      newTab: true,
    });
    const component = runtime.app.views.get("test-view")?.component as (
      props: Record<string, unknown>,
    ) => {
      props: {
        children: { props: { children: { props: Record<string, unknown> } } };
      };
    };
    expect(typeof component).toBe("function");

    const element = component({ leaf, app: runtime.app });
    const inner = element.props.children.props.children.props;
    const tab = inner.tab as {
      id: string;
      path: string;
      title: string;
      viewType: string;
    };
    expect(tab.id).toBe(leaf.id);
    expect(tab.path).toBe("x.md");
    expect(tab.title).toBe("X");
    expect(tab.viewType).toBe("test-view");
    expect(inner.paneId).toBe(leaf.parent?.id);
    expect(inner.leaf).toBe(leaf);
  });

  it("dispose clears the registered runtime", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", transport });
    expect(getAppRuntime()).toBe(runtime);

    runtime.dispose();
    expect(getAppRuntime()).toBeNull();
    runtime = null;
  });
});
