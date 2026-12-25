import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentCommands,
  getRecentCommands,
  recordRecentCommand,
  setRecentCommands,
  setRecentStorageAdapter,
} from "@workspace/commands";
import { getPickerServices, getViewServices } from "@workspace/views";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import { resolveActiveController } from "../shared/actions/activeEditor";
import { useVaultTreeStore } from "../features/vault";
import { useBookmarksStore } from "../features/bookmarks";
import { usePluginsStore } from "../features/plugins";
import {
  useTemplatePickerStore,
  useTemplateRecentsStore,
} from "../features/templates";
import { useOnboardingStore } from "../features/onboarding";
import { useSettingsStore } from "../features/settings";
import { useVaultExplorerStore } from "../features/vault";
import { getEditorControllerRegistry } from "../features/editor";
import { createAppRuntime, type AppRuntime } from "./appRuntime";
import { initWorkspaceCommandRecents } from "../shared/commands/workspaceCommandRecents";
import { registerLegacyView } from "./appViews";

function fakeTransport(): FakeTransport & { queries: FakeTransport["calls"] } {
  const transport = createFakeTransport();
  return Object.assign(transport, { queries: transport.calls });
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
});

describe("createAppRuntime", () => {
  it("registers the runtime and hydrates a v3 vault through migration", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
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
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });

    runtime.persistence.schedule();
    await expect(runtime.flush()).resolves.toBe("clean");
    expect(
      transport.queries.filter((q) => q.endpoint === "save_workspace_state"),
    ).toHaveLength(0);

    runtime.hydrate(V3_FIXTURE);
    runtime.persistence.schedule();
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
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });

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
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    registerLegacyView(runtime.app, {
      type: "test-view",
      name: "Test view",
      component: ((props: Record<string, unknown>) => {
        seen.push(props);
        return null;
      }) as never,
    });
    runtime.hydrate(V3_FIXTURE);

    const leaf = runtime.workspace.getLeaf({
      viewType: "test-view",
      state: { path: "x.md", title: "X" },
      newTab: true,
    });
    const component = runtime.app.views.get("test-view")?.component as (
      props: Record<string, unknown>,
    ) => { props: Record<string, unknown> };
    expect(typeof component).toBe("function");

    const element = component({ leaf, app: runtime.app });
    const inner = element.props;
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
    // Controllers key by leaf id: non-stacked panes mount every tab at once,
    // so the shared pane id would clobber sibling editors.
    expect(inner.leafId).toBe(leaf.id);
    expect(inner.paneId).toBe(leaf.parent?.id);
    expect(inner.leaf).toBe(leaf);
  });

  it("keys editor controllers by leaf id so sibling tabs stay isolated", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(V3_FIXTURE);

    const first = {
      id: "controller-t1",
      refreshStatusStats: () => {},
    } as never;
    const second = {
      id: "controller-t2",
      refreshStatusStats: () => {},
    } as never;
    const editors = getEditorControllerRegistry()!;
    const off1 = editors.register("t1", first);
    const off2 = editors.register("t2", second);
    try {
      const workspace = runtime.workspace;
      workspace.setActiveLeaf(workspace.getLeafById("t1"), { focus: false });
      expect(resolveActiveController()).toBe(first);
      workspace.setActiveLeaf(workspace.getLeafById("t2"), { focus: false });
      expect(resolveActiveController()).toBe(second);
      // Unregistering one sibling leaves the other registered.
      off1.dispose();
      workspace.setActiveLeaf(workspace.getLeafById("t2"), { focus: false });
      expect(resolveActiveController()).toBe(second);
    } finally {
      off1.dispose();
      off2.dispose();
    }
  });

  it("seeds app workspace/keymap slots, vault session, and initial settings", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({
      vaultPath: "/vaults/demo",
      directTransport: transport,
      listen: transport.listen,
      initialSettings: { theme: "dark", tabSize: "2" },
    });
    expect(runtime.app.workspace).toBe(runtime.workspace);
    expect(runtime.app.keymap).toBeDefined();
    expect(runtime.app.vault.vaultPath).toBe("/vaults/demo");
    expect(runtime.app.vault.vaultName).toBe("demo");
    expect(runtime.app.vault.bootReady).toBe(true);
    expect(runtime.app.settings.get("theme")).toBe("dark");
  });

  it("boots fresh vaults with the registry default docks", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });

    expect(runtime.hydrate(null)).toBe("default");

    const leaves = runtime.workspace.getAllLeaves();
    const dockTypes = leaves
      .filter((leaf) => leaf.isInSidedock())
      .map((leaf) => leaf.viewType);
    expect(dockTypes).toEqual(
      expect.arrayContaining([
        "file-explorer",
        "search",
        "bookmarks",
        "backlinks",
        "outgoing-links",
        "tags",
      ]),
    );
    // Unregistered types are filtered out by the registry-backed factory.
    expect(dockTypes).not.toContain("outline");
    expect(runtime.workspace.leftSplit.collapsed).toBe(false);
  });

  it("saves live vault-tree folders over the hydrated snapshot slice", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    useVaultTreeStore.getState().setOpenFolders(["live-folder"]);
    try {
      runtime.hydrate({
        version: 4,
        main: { id: "pane-main", type: "tabs", currentTab: 0, children: [] },
        left: {
          id: "sidedock-left",
          type: "split",
          direction: "vertical",
          collapsed: false,
          width: 280,
          children: [],
        },
        right: {
          id: "sidedock-right",
          type: "split",
          direction: "vertical",
          collapsed: true,
          width: 300,
          children: [],
        },
        active: null,
        vaultTree: { expandedPaths: ["stale-folder"] },
      });
      runtime.persistence.schedule();
      await expect(runtime.flush()).resolves.toBe("written");
      const saves = transport.queries.filter(
        (q) => q.endpoint === "save_workspace_state",
      );
      expect(saves).toHaveLength(1);
      const snapshot = saves[0]!.args?.snapshot as {
        treeExpandedFolders: string[];
      };
      expect(snapshot.treeExpandedFolders).toEqual(["live-folder"]);
    } finally {
      useVaultTreeStore.getState().setOpenFolders([]);
    }
  });

  it("persists command recents through the workspace save path", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    try {
      runtime.hydrate(null);
      initWorkspaceCommandRecents([], () => {
        getAppRuntime()?.workspace.requestSaveLayout();
      });
      recordRecentCommand("editor:save");
      recordRecentCommand("workspace:quick-switcher");
      recordRecentCommand("editor:save");

      await expect(runtime.flush()).resolves.toBe("written");
      const saves = transport.queries.filter(
        (q) => q.endpoint === "save_workspace_state",
      );
      expect(saves).toHaveLength(1);
      const snapshot = saves[0]!.args?.snapshot as {
        commandRecents: string[];
      };
      expect(snapshot.commandRecents).toEqual([
        "editor:save",
        "workspace:quick-switcher",
      ]);
    } finally {
      setRecentStorageAdapter(null);
      clearRecentCommands();
    }
  });

  it("applies theme bundle updates from the hub events", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    try {
      runtime.app.events.emit("theme:bundle-updated", {
        compiledCss: ".from-bundle { color: red; }",
        enabledSnippets: [],
        customTheme: null,
        mtimes: {},
      });
      const style = document.getElementById("basalt-vault-theme-bundle");
      expect(style?.textContent).toContain(".from-bundle");
    } finally {
      document.getElementById("basalt-vault-theme-bundle")?.remove();
    }
  });

  it("flush({ forceHarvest: true }) writes a clean layout, plain flush stays clean", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(V3_FIXTURE);

    await expect(runtime.flush()).resolves.toBe("clean");
    expect(
      transport.queries.filter((q) => q.endpoint === "save_workspace_state"),
    ).toHaveLength(0);

    await expect(runtime.flush({ forceHarvest: true })).resolves.toBe(
      "written",
    );
    expect(
      transport.queries.filter((q) => q.endpoint === "save_workspace_state"),
    ).toHaveLength(1);
  });

  it("syncs plugin leaf extensions through the runtime transport on start", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });

    await vi.waitFor(() => {
      const syncs = transport.queries.filter(
        (q) => q.endpoint === "set_plugin_leaf_extensions",
      );
      expect(syncs).toHaveLength(1);
      expect(syncs[0]!.args?.extensions).toEqual([]);
    });
  });

  it("projects app.settings into the settings store while bound, and unbinds on dispose", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({
      vaultPath: "/vault",
      directTransport: transport,
      listen: transport.listen,
      initialSettings: { theme: "auto" },
    });

    await runtime.app.settings.set("fileSortOrder", "name-desc");
    expect(useSettingsStore.getState().values.fileSortOrder).toBe(
      "name-desc",
    );

    const app = runtime.app;
    runtime.dispose();
    runtime = null;
    const projected = useSettingsStore.getState().values.theme;
    await app.settings.set("theme", "light");
    expect(useSettingsStore.getState().values.theme).toBe(projected);
  });

  it("clears vault-scoped stores on vault:reset with no dock mounted", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    try {
      runtime.app.search.setState({
        searchQuery: "needle",
        dockSearchQuery: "dock",
        isSearchOpen: true,
      });
      useTemplateRecentsStore.getState().setRecents(["daily.md"]);
      setRecentCommands(["workspace:quick-switcher", "unknown:command"]);
      useTemplatePickerStore.setState({ isOpen: true, templates: ["daily.md"] });
      useOnboardingStore.setState({
        status: { state: "pending" } as never,
        busy: true,
      });
      useVaultExplorerStore.getState().selectOne("a.md");
      useBookmarksStore.setState({
        collapsedGroups: { g1: true },
      });
      usePluginsStore.getState().addNotice("hello");
      runtime.app.plugins.setPlugins([
        {
          id: "p1",
          name: "P1",
          status: { kind: "loaded" },
          commands: [],
          views: [],
          leaves: [],
        },
      ] as never);

      runtime.app.events.emit("vault:reset", {
        ingressEpoch: 1,
        generation: null,
        reason: "test",
      });

      expect(runtime.app.search.getState().searchQuery).toBe("");
      expect(runtime.app.search.getState().isSearchOpen).toBe(false);
      expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([]);
      expect(getRecentCommands()).toEqual([]);
      expect(useTemplatePickerStore.getState().isOpen).toBe(false);
      expect(useTemplatePickerStore.getState().templates).toEqual([]);
      expect(useOnboardingStore.getState().status).toBeNull();
      expect(useOnboardingStore.getState().busy).toBe(false);
      expect(useVaultExplorerStore.getState().selectedIds.size).toBe(0);
      expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
      expect(usePluginsStore.getState().notices).toEqual([]);
      expect(runtime.app.plugins.plugins).toEqual([]);
    } finally {
      runtime.app.search.reset();
      useTemplateRecentsStore.getState().reset();
      useTemplatePickerStore.getState().reset();
      useOnboardingStore.getState().reset();
      useVaultExplorerStore.getState().reset();
      useBookmarksStore.getState().reset();
      usePluginsStore.getState().reset();
    }
  });

  it("prunes recents named by removed or renamed-away paths in a vault batch", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    try {
      runtime.app.recents.setRecents(["a.md", "b.md", "c.md"]);
      const leaf = runtime.workspace.getLeaf({
        viewType: "markdown",
        state: { path: "c.md", title: "c" },
        newTab: true,
      });
      leaf.navigate({ viewType: "markdown", state: { path: "a.md", title: "a" } });
      leaf.navigate({ viewType: "markdown", state: { path: "b.md", title: "b" } });
      leaf.navigate({ viewType: "markdown", state: { path: "c.md", title: "c" } });
      const change = (kind: string, path: string, oldPath: string | null) => ({
        path,
        oldPath,
        kind,
        mtime: null,
        tagsChanged: false,
        linksChanged: false,
        structural: true,
      });

      runtime.app.events.emit("vault:changed", {
        generation: 1,
        revision: 1,
        origin: "external",
        changes: [
          change("removed", "a.md", null),
          change("created", "d.md", "b.md"),
        ],
        truncated: false,
        needsTreeRefresh: true,
        needsLinkRefresh: false,
        paths: new Set(["a.md", "d.md"]),
      } as never);

      expect([...runtime.app.recents.paths]).toEqual(["c.md"]);
      const historyPaths = leaf.history
        .serialize()
        .entries.map((entry) => entry.path);
      expect(historyPaths).not.toContain("a.md");
      expect(historyPaths).not.toContain("b.md");
      expect(leaf.state.path).toBe("c.md");
    } finally {
      runtime.app.recents.clearRecents();
    }
  });

  it("dispose clears the view and picker service singletons", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    expect(getViewServices()).toBe(runtime.viewServices);
    expect(getPickerServices()).not.toBeNull();

    runtime.dispose();
    runtime = null;

    expect(getViewServices()).toBeNull();
    expect(getPickerServices()).toBeNull();
  });

  it("dispose unregisters views and removes page-exit listeners", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    const app = runtime.app;
    expect(app.views.get("markdown")).toBeDefined();
    const removeSpy = vi.spyOn(window, "removeEventListener");

    runtime.dispose();
    runtime = null;

    const removedTypes = removeSpy.mock.calls.map(([type]) => type);
    expect(removedTypes).toContain("beforeunload");
    expect(removedTypes).toContain("pagehide");
    expect(app.views.get("markdown")).toBeUndefined();
  });

  it("dispose clears the registered runtime", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    expect(getAppRuntime()).toBe(runtime);

    runtime.dispose();
    expect(getAppRuntime()).toBeNull();
    runtime = null;
  });

  it("harvests closing leaf view state into ViewStateRegistry and persists on save_workspace_state", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(V3_FIXTURE);

    const leaf = runtime.workspace.getLeafById("t1");
    if (!leaf) throw new Error("expected leaf t1");
    let scrollTop = 240;
    const reg = runtime.app.viewStates.register(leaf.id, {
      getViewState: () => ({ type: "markdown", scroll: { top: scrollTop } }),
    });

    scrollTop = 480;
    runtime.workspace.closeLeaf(leaf);
    reg.dispose();

    expect(runtime.app.viewStates.getPendingFileState("a.md")).toEqual({
      type: "markdown",
      scroll: { top: 480 },
    });

    await expect(runtime.flush()).resolves.toBe("written");
    const saves = transport.queries.filter((q) => q.endpoint === "save_workspace_state");
    expect(saves).toHaveLength(1);
    expect(saves[0]!.args?.file_view_states).toEqual([
      { path: "a.md", state: '{"type":"markdown","scroll":{"top":480}}' },
    ]);
    expect(runtime.app.viewStates.pendingSize).toBe(0);
  });

  it("harvests outgoing leaf on active-leaf switch and lets live state override stale pending state", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(V3_FIXTURE);

    const t1 = runtime.workspace.getLeafById("t1");
    const t2 = runtime.workspace.getLeafById("t2");
    if (!t1 || !t2) throw new Error("expected leaves t1 and t2");

    let t1Scroll = 100;
    runtime.app.viewStates.register(t1.id, {
      getViewState: () => ({ type: "markdown", scroll: { top: t1Scroll } }),
    });
    runtime.app.viewStates.register(t2.id, {
      getViewState: () => ({ type: "markdown", scroll: { top: 300 } }),
    });

    runtime.workspace.setActiveLeaf(t2, { focus: false });
    runtime.workspace.setActiveLeaf(t1, { focus: false });
    expect(runtime.app.viewStates.getPendingFileState("b.md")).toEqual({
      type: "markdown",
      scroll: { top: 300 },
    });

    t1Scroll = 999;
    runtime.app.viewStates.recordFileState("a.md", {
      type: "markdown",
      scroll: { top: 50 },
    });

    await expect(runtime.flush({ forceHarvest: true })).resolves.toBe("written");
    const saves = transport.queries.filter((q) => q.endpoint === "save_workspace_state");
    const rows = saves[saves.length - 1]!.args?.file_view_states as Array<{
      path: string;
      state: string;
    }>;
    expect(rows).toEqual(
      expect.arrayContaining([
        { path: "a.md", state: '{"type":"markdown","scroll":{"top":999}}' },
        { path: "b.md", state: '{"type":"markdown","scroll":{"top":300}}' },
      ]),
    );
  });

  it("persists non-file view state passively into snapshot leaf state on flush", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(V3_FIXTURE);

    const graphLeaf = runtime.workspace.getLeaf({
      viewType: "graph",
      state: { path: "view://graph", title: "Graph" },
      newTab: true,
    });
    runtime.app.viewStates.register(graphLeaf.id, {
      getViewState: () => ({
        type: "graph",
        local: true,
        localRoot: "a.md",
      }),
    });

    await expect(runtime.flush({ forceHarvest: true })).resolves.toBe("written");
    const saves = transport.queries.filter((q) => q.endpoint === "save_workspace_state");
    const snapshot = saves[saves.length - 1]!.args?.snapshot as {
      tabs: {
        root: {
          main: {
            type: string;
            children: Array<{ id: string; state: { state: Record<string, unknown> } }>;
          };
        };
      };
    };
    const savedLeaf = snapshot.tabs.root.main.children.find(
      (child) => child.id === graphLeaf.id,
    );
    expect(savedLeaf?.state.state.viewState).toEqual({
      type: "graph",
      local: true,
      localRoot: "a.md",
    });
  });

  it("rekeys pending file view states across vault:changed rename batches", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.app.viewStates.recordFileState("old.canvas", {
      type: "canvas",
      pan: { x: 4, y: 8 },
      zoom: 2,
    });

    runtime.app.events.emit("vault:changed", {
      generation: 1,
      revision: 1,
      origin: "external",
      changes: [
        {
          path: "renamed.canvas",
          oldPath: "old.canvas",
          kind: "created",
          mtime: null,
          tagsChanged: false,
          linksChanged: false,
          structural: true,
        },
      ],
      truncated: false,
      needsTreeRefresh: true,
      needsLinkRefresh: false,
      paths: new Set(["renamed.canvas"]),
    } as never);

    expect(runtime.app.viewStates.getPendingFileState("old.canvas")).toBeUndefined();
    expect(runtime.app.viewStates.getPendingFileState("renamed.canvas")).toEqual({
      type: "canvas",
      pan: { x: 4, y: 8 },
      zoom: 2,
    });
  });

  it("clears viewStates on runtime dispose so no state leaks across vault switches", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault-one", directTransport: transport, listen: transport.listen });
    const oldViewStates = runtime.app.viewStates;
    oldViewStates.register("leaf-1", {
      getViewState: () => ({ type: "markdown", scroll: { top: 120 } }),
    });
    oldViewStates.recordFileState("notes/one.md", {
      type: "markdown",
      scroll: { top: 120 },
    });

    runtime.dispose();
    expect(oldViewStates.size).toBe(0);
    expect(oldViewStates.pendingSize).toBe(0);

    runtime = createAppRuntime({ vaultPath: "/vault-two", directTransport: transport, listen: transport.listen });
    expect(runtime.app.viewStates).not.toBe(oldViewStates);
    expect(runtime.app.viewStates.size).toBe(0);
    expect(runtime.app.viewStates.pendingSize).toBe(0);
    expect(runtime.app.viewStates.drainPendingFileStates()).toEqual([]);
  });
});
