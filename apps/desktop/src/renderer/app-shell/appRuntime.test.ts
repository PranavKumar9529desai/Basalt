import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getRecentCommands,
  recordRecentCommand,
  setRecentCommands,
} from "@workspace/commands";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import { resolveActiveController } from "../shared/actions/activeEditor";
import { getEditorControllerRegistry } from "../features/editor/runtime";
import { basesHost } from "../features/bases";
import {
  getPluginHostClient,
  pluginEventBus,
} from "../features/plugins";
import { createAppRuntime, type AppRuntime } from "./appRuntime";
import type { BootResult } from "../features/vault";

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
    expect(snapshot.tabs.version).toBe(5);
    expect(snapshot.tabs.root.version).toBe(5);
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
    expect(runtime.app.views.get("markdown")?.createView).toBeDefined();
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
    runtime.app.presentation.vaultTree.store.getState().setOpenFolders(["live-folder"]);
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
        tabs: { version: number; root: { version: number; openFolders: string[] } };
      };
      expect(snapshot.tabs.version).toBe(5);
      expect(snapshot.tabs.root.version).toBe(5);
      expect(snapshot.tabs.root.openFolders).toEqual(["live-folder"]);
      expect("treeExpandedFolders" in snapshot).toBe(false);
      expect("recentFiles" in snapshot).toBe(false);
    } finally {
      runtime!.app.presentation.vaultTree.store.getState().setOpenFolders([]);
    }
  });

  it("persists command recents through the runtime-owned workspace save path", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(null);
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
  });

  it("round-trips recent files through v5 save and reload", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    runtime.hydrate(null);
    runtime.app.recents.setRecents(["notes/a.md", "notes/b.md"]);
    runtime.persistence.schedule();

    await expect(runtime.flush()).resolves.toBe("written");
    const save = transport.queries.find(
      (q) => q.endpoint === "save_workspace_state",
    );
    expect(save).toBeDefined();
    const saved = save!.args?.snapshot as {
      tabs: { version: number; root: { recentFiles: string[] } };
    };
    expect(saved.tabs.version).toBe(5);
    expect(saved.tabs.root.recentFiles).toEqual(["notes/a.md", "notes/b.md"]);
    expect("recentFiles" in (saved as Record<string, unknown>)).toBe(false);

    runtime.dispose();
    runtime = null;
    runtime = createAppRuntime({
      vaultPath: "/vault",
      directTransport: fakeTransport(),
      listen: transport.listen,
    });
    expect(runtime.hydrate(saved)).toBe("v5");
    expect([...runtime.app.recents.paths]).toEqual(["notes/a.md", "notes/b.md"]);
  });

  it("keeps v4 legacy recentFiles through migration on boot hydration", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    const v4 = {
      version: 1,
      tabs: {
        version: 4,
        tabs: [],
        root: {
          version: 4,
          main: {
            id: "pane-main",
            type: "tabs",
            currentTab: 0,
            children: [
              {
                id: "leaf-a",
                type: "leaf",
                state: { type: "markdown", state: { path: "notes/a.md" } },
              },
            ],
          },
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
          active: "leaf-a",
        },
      },
      recentFiles: ["notes/a.md", "notes/b.md"],
    };
    expect(runtime.hydrate(v4)).toBe("migrated-v4");
    expect([...runtime.app.recents.paths]).toEqual(["notes/a.md", "notes/b.md"]);
  });

  it("boots from workspace_recovery when the live v5 layout is structurally invalid", () => {
    const transport = fakeTransport();
    const recovery = {
      version: 1,
      tabs: {
        version: 5,
        tabs: [],
        root: {
          version: 5,
          main: {
            id: "pane-main",
            type: "tabs",
            currentTab: 0,
            children: [
              {
                id: "leaf-recovered",
                type: "leaf",
                state: { type: "markdown", state: { path: "notes/recovered.md" } },
              },
            ],
          },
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
          active: "leaf-recovered",
          openFolders: ["notes"],
          recentFiles: ["notes/recovered.md"],
        },
      },
    };
    const boot = {
      vault_path: "/vault",
      note_count: 1,
      status: "loaded_cache",
      tree: [],
      settings: {},
      vault_settings: {},
      workspace: {
        version: 1,
        tabs: {
          version: 5,
          tabs: [],
          root: {
            version: 5,
            main: { id: "broken-main" },
            left: null,
            right: null,
            active: 1,
          },
        },
      },
      workspace_recovery: recovery,
      timings: {},
      indexing: false,
      theme_bundle: null,
    } as unknown as BootResult;
    runtime = createAppRuntime({
      vaultPath: "/vault",
      directTransport: transport,
      listen: transport.listen,
      boot,
    });

    expect(runtime.hydrate(boot.workspace)).toBe("last-known-good");
    expect(runtime.workspace.getLeafById("leaf-recovered")?.state.path).toBe(
      "notes/recovered.md",
    );
    expect([...runtime.app.recents.paths]).toEqual(["notes/recovered.md"]);
    expect(
      [...runtime.app.presentation.vaultTree.store.getState().openFolders],
    ).toEqual(["notes"]);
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

    const hostPresentation = runtime.hostPresentation;
    await runtime.app.settings.set("fileSortOrder", "name-desc");
    expect(hostPresentation.settingsData.getSnapshot().fileSortOrder).toBe(
      "name-desc",
    );

    const app = runtime.app;
    runtime.dispose();
    runtime = null;
    const projected = hostPresentation.settingsData.getSnapshot().theme;
    await app.settings.set("theme", "light");
    expect(hostPresentation.settingsData.getSnapshot().theme).toBe(projected);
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
      const presentation = runtime.app.presentation;
      presentation.templates.recents.getState().setRecents(["daily.md"]);
      setRecentCommands(["workspace:quick-switcher", "unknown:command"]);
      presentation.templates.picker.setState({ isOpen: true, templates: ["daily.md"] });
      presentation.onboarding.store.setState({
        status: {
          state: "pending",
          generation: 1,
          vault_path: "/vault",
          plan: {
            entries: [],
            counts: {
              app_settings: 0,
              vault_settings: 0,
              conflicts: 0,
              skipped: 0,
            },
          },
        },
        busy: true,
      });
      presentation.vaultExplorer.getState().selectOne("a.md");
      presentation.bookmarks.collapsed.setState({
        collapsedGroups: { g1: true },
      });
      presentation.plugins.store.getState().addNotice("hello");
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
      expect(presentation.templates.recents.getState().recentTemplates).toEqual([]);
      expect(getRecentCommands()).toEqual([]);
      expect(presentation.templates.picker.getState().isOpen).toBe(false);
      expect(presentation.templates.picker.getState().templates).toEqual([]);
      expect(presentation.onboarding.store.getState().status).toBeNull();
      expect(presentation.onboarding.store.getState().busy).toBe(false);
      expect(presentation.vaultExplorer.getState().selectedIds.size).toBe(0);
      expect(presentation.bookmarks.collapsed.getState().collapsedGroups).toEqual({});
      expect(presentation.plugins.store.getState().notices).toEqual([]);
      expect(runtime.app.plugins.plugins).toEqual([]);
    } finally {
      runtime.app.search.reset();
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

    runtime.app.viewStates.register(t2.id, {
      getViewState: () => ({ type: "markdown", scroll: { top: 300 } }),
    });

    runtime.workspace.setActiveLeaf(t2, { focus: false });
    runtime.workspace.setActiveLeaf(t1, { focus: false });
    expect(runtime.app.viewStates.getPendingFileState("b.md")).toEqual({
      type: "markdown",
      scroll: { top: 300 },
    });

    const t1Scroll = 999;
    runtime.app.viewStates.register(t1.id, {
      getViewState: () => ({ type: "markdown", scroll: { top: t1Scroll } }),
    });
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

  it("publishes community plugin roster updates while active and unsubscribes on dispose", async () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({ vaultPath: "/vault", directTransport: transport, listen: transport.listen });
    const communityPluginsSignal = runtime.hostPresentation.communityRoster.roster;

    expect(communityPluginsSignal.get()).not.toBeNull();
    transport.setResult("list_plugins", [
      { id: "sample", name: "Sample", version: "1.0.0", enabled: true },
    ]);
    await runtime.app.plugins.loadPlugins();

    expect(communityPluginsSignal.get()?.plugins.map((p) => p.id)).toEqual([
      "sample",
    ]);

    const disposedPlugins = runtime.app.plugins;
    runtime.dispose();
    runtime = null;
    expect(communityPluginsSignal.get()).toBeNull();

    transport.setResult("list_plugins", [
      { id: "after-dispose", name: "After", version: "1.0.0", enabled: true },
    ]);
    await disposedPlugins.loadPlugins();
    expect(communityPluginsSignal.get()).toBeNull();
  });

  it("clears bases/plugin bindings and plugin event handlers across vault switch/close", () => {
    const transport = fakeTransport();
    runtime = createAppRuntime({
      vaultPath: "/vault-one",
      directTransport: transport,
      listen: transport.listen,
    });
    const firstApp = runtime.app;
    expect(basesHost()).not.toBeNull();
    expect(getPluginHostClient()).toBe(firstApp.plugins);

    const listener = vi.fn();
    pluginEventBus.on("change", listener);
    pluginEventBus.emit("change", 1);
    expect(listener).toHaveBeenCalledTimes(1);

    runtime = createAppRuntime({
      vaultPath: "/vault-two",
      directTransport: transport,
      listen: transport.listen,
    });
    expect(pluginEventBus.listenerCount("change")).toBe(0);
    listener.mockClear();
    pluginEventBus.emit("change", 2);
    expect(listener).not.toHaveBeenCalled();
    expect(basesHost()).not.toBeNull();
    expect(getPluginHostClient()).toBe(runtime.app.plugins);
    expect(getPluginHostClient()).not.toBe(firstApp.plugins);

    runtime.dispose();
    runtime = null;
    expect(basesHost()).toBeNull();
    expect(getPluginHostClient()).toBeNull();
  });
});
