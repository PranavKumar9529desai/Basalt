import { StrictMode, act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Workspace,
  WorkspaceLeaf,
  WorkspaceTabs,
  type WorkspaceSnapshotV4,
} from "../features/workspace";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- test exercises the real debounced workspace persistence controller
import { WorkspacePersistenceController } from "../features/workspace/persistence/PersistenceController";
import {
  createWorkspaceEventSink,
  EventBus,
} from "../shared/app";
import { LeafPortalHost } from "./LeafPortalHost";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface ProbeStats {
  mounts: Map<string, number>;
  unmounts: Map<string, number>;
}

function createProbeView(
  stats: ProbeStats,
): (props: { leaf: WorkspaceLeaf }) => ReactNode {
  return function ProbeView({ leaf }) {
    useEffect(() => {
      stats.mounts.set(leaf.id, (stats.mounts.get(leaf.id) ?? 0) + 1);
      return () => {
        stats.unmounts.set(leaf.id, (stats.unmounts.get(leaf.id) ?? 0) + 1);
      };
    }, [leaf.id]);
    return (
      <div className="probe-view" data-probe={leaf.id}>
        <div className="probe-scroll">
          <p>{leaf.getTitle()}</p>
        </div>
      </div>
    );
  };
}

type TestApp = Awaited<
  ReturnType<(typeof import("../shared/app"))["createApp"]>
>;

interface Harness {
  app: TestApp;
  workspace: Workspace;
  persistence: WorkspacePersistenceController;
  write: ReturnType<typeof vi.fn>;
  stats: ProbeStats;
  root: Root;
  host: HTMLDivElement;
  portalHostEl: HTMLDivElement;
}

let harness: Harness | null = null;

async function makeHarness(snapshot?: WorkspaceSnapshotV4): Promise<Harness> {
  const { createApp } = await import("../shared/app");
  const { createFakeTransport } = await import("../shared/app/testing");
  const transport = createFakeTransport();
  const app = createApp({
    directTransport: transport,
    listen: transport.listen,
    focusTarget: null,
    visibilityTarget: null,
  });
  const stats: ProbeStats = { mounts: new Map(), unmounts: new Map() };
  const Probe = createProbeView(stats);
  app.views.register({ type: "markdown", component: Probe });
  app.views.register({ type: "canvas", component: Probe });
  app.views.register({ type: "file-explorer", component: Probe });
  app.views.register({ type: "calendar", component: Probe });

  const write = vi.fn(() => undefined);
  let workspace!: Workspace;
  const persistence = new WorkspacePersistenceController({
    capture: () => workspace.serialize(),
    write,
  });
  workspace = new Workspace({
    views: app.views,
    persistence,
    events: createWorkspaceEventSink(app.events),
  });

  const host = document.createElement("div");
  document.body.append(host);
  workspace.attachTo(host);
  if (snapshot) act(() => workspace.hydrate(snapshot));

  const portalHostEl = document.createElement("div");
  document.body.append(portalHostEl);
  const root = createRoot(portalHostEl);
  act(() => {
    root.render(<LeafPortalHost workspace={workspace} app={app} />);
  });

  harness = { app, workspace, persistence, write, stats, root, host, portalHostEl };
  return harness;
}

afterEach(() => {
  if (!harness) return;
  const current = harness;
  harness = null;
  act(() => current.root.unmount());
  current.workspace.dispose();
  current.persistence.dispose();
  current.app.dispose();
  current.host.remove();
  current.portalHostEl.remove();
});

function leaf(id: string): WorkspaceLeaf {
  const found = harness?.workspace.getLeafById(id);
  if (!found) throw new Error(`leaf ${id} not found`);
  return found;
}

function mdLeaf(id: string, path: string, pinned = false) {
  return {
    id,
    type: "leaf" as const,
    ...(pinned ? { pinned: true } : {}),
    state: { type: "markdown", state: { path } },
  };
}

function roundTripSnapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "main-split",
      type: "split",
      direction: "horizontal",
      children: [
        {
          id: "pane-a",
          type: "tabs",
          currentTab: 1,
          children: [mdLeaf("leaf-a", "a.md"), mdLeaf("leaf-b", "b.md", true)],
        },
        {
          id: "pane-b",
          type: "tabs",
          dimension: 40,
          currentTab: 0,
          children: [mdLeaf("leaf-c", "c.md")],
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
          id: "pane-left",
          type: "tabs",
          currentTab: 0,
          children: [
            {
              id: "leaf-l",
              type: "leaf" as const,
              state: { type: "file-explorer", state: {} },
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
      children: [],
    },
    active: "leaf-b",
  };
}

describe("imperative workspace + LeafPortalHost", () => {
  it("hydrates a v4 snapshot across main/left/right and round-trips it", async () => {
    const snapshot = roundTripSnapshot();
    const { workspace, stats } = await makeHarness(snapshot);

    expect(workspace.serialize()).toEqual(snapshot);
    expect(workspace.activeLeaf?.id).toBe("leaf-b");
    expect(workspace.mostRecentNavigationLeaf?.id).toBe("leaf-b");
    expect(leaf("leaf-l").isInSidedock()).toBe(true);
    expect(leaf("leaf-a").isInSidedock()).toBe(false);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(leaf("leaf-a").contentEl.querySelector(".probe-view")).not.toBeNull();
  });

  it("owns the pane-body DOM contract and recomputes data-state-key on state change", async () => {
    await makeHarness(roundTripSnapshot());
    const leafA = leaf("leaf-a");
    const paneBody = leafA.contentEl.querySelector<HTMLElement>(
      "[data-basalt-pane-body]",
    );
    if (!paneBody) throw new Error("pane-body div missing");
    expect(paneBody.dataset.paneId).toBe("pane-a");
    expect(paneBody.className).toContain("relative");
    expect(paneBody.className).toContain("flex-1");
    const outer = paneBody.parentElement;
    if (!outer) throw new Error("pane-body outer div missing");
    expect(outer.className).toContain("flex");
    expect(outer.className).toContain("h-full");
    const initialKey = outer.dataset.stateKey ?? "";
    expect(initialKey).toContain("markdown|");
    expect(paneBody.querySelector(".probe-view")).not.toBeNull();

    act(() => leafA.setViewState({ state: { path: "renamed.md" } }));
    expect(outer.dataset.stateKey).not.toBe(initialKey);
    expect(outer.dataset.stateKey).toContain("markdown|");
  });

  it("re-renders the view content when an existing leaf is repointed", async () => {
    await makeHarness(roundTripSnapshot());
    const leafA = leaf("leaf-a");
    const probeTitle = () =>
      leafA.contentEl.querySelector(".probe-view p")?.textContent;
    expect(probeTitle()).toBe("a");

    // A quick-switcher/search open reuses the active leaf: setViewState
    // mutates the same leaf object, so the portal must not serve a cached
    // content element keyed on leaf identity.
    act(() => leafA.setViewState({ state: { path: "renamed.md" } }));

    expect(probeTitle()).toBe("renamed");
  });

  it("renders a fragment-rooted view inside the pane-body div", async () => {
    function FragmentView({ leaf: fragmentLeaf }: { leaf: WorkspaceLeaf }) {
      return <>{fragmentLeaf.getTitle()}</>;
    }
    const events = new EventBus();
    const workspace = new Workspace({ events: createWorkspaceEventSink(events) });
    const host = document.createElement("div");
    const portalHost = document.createElement("div");
    document.body.append(host, portalHost);
    workspace.attachTo(host);
    const tabs = workspace.getLeaf().parent as WorkspaceTabs;
    const leafA = workspace.createLeaf("markdown", { path: "frag.md" });
    tabs.insertChild(leafA);
    const app = {
      views: {
        get: (type: string) =>
          type === "markdown" ? { component: FragmentView } : undefined,
      },
      events,
    };
    const root = createRoot(portalHost);
    await act(async () => {
      root.render(<LeafPortalHost workspace={workspace} app={app} />);
    });
    const paneBody = leafA.contentEl.querySelector("[data-basalt-pane-body]");
    expect(paneBody).not.toBeNull();
    expect(paneBody?.textContent).toContain("frag");
    await act(async () => {
      root.unmount();
    });
    workspace.dispose();
    host.remove();
    portalHost.remove();
  });

  it("reparents a leaf main -> left -> right -> main with no remount and scroll preserved", async () => {
    const { workspace, stats } = await makeHarness(roundTripSnapshot());
    const leafA = leaf("leaf-a");
    const containerBefore = leafA.containerEl;
    const scroller = leafA.contentEl.querySelector<HTMLElement>(".probe-scroll");
    if (!scroller) throw new Error("probe scroller missing");
    scroller.scrollTop = 121;
    scroller.scrollLeft = 33;

    act(() => workspace.moveLeafToSide(leafA, "left"));
    expect(leafA.containerEl).toBe(containerBefore);
    expect(leafA.isInSidedock()).toBe(true);
    expect(leafA.containerEl.closest(".mod-left-split")).not.toBeNull();
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
    expect(scroller.scrollTop).toBe(121);
    expect(scroller.scrollLeft).toBe(33);

    act(() => workspace.moveLeafToSide(leafA, "right"));
    expect(leafA.containerEl.closest(".mod-right-split")).not.toBeNull();
    expect(workspace.rightSplit.collapsed).toBe(false);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(scroller.scrollTop).toBe(121);

    act(() => workspace.moveLeafToSide(leafA, "main"));
    expect(leafA.containerEl.closest(".mod-root")).not.toBeNull();
    expect(leafA.isInSidedock()).toBe(false);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
    expect(scroller.scrollTop).toBe(121);
    expect(scroller.scrollLeft).toBe(33);
  });

  it("normalizer prunes empty panes, unwraps single-child splits, and auto-collapses an emptied dock", async () => {
    const snapshot: WorkspaceSnapshotV4 = {
      version: 4,
      main: {
        id: "main-split",
        type: "split",
        direction: "horizontal",
        children: [
          { id: "pane-empty", type: "tabs", currentTab: 0, children: [] },
          {
            id: "split-single",
            type: "split",
            direction: "vertical",
            children: [
              {
                id: "pane-real",
                type: "tabs",
                currentTab: 0,
                children: [mdLeaf("leaf-real", "real.md")],
              },
            ],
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
                id: "leaf-l",
                type: "leaf",
                state: { type: "file-explorer", state: {} },
              },
            ],
          },
        ],
      },
      right: roundTripSnapshot().right,
      active: "leaf-real",
    };
    const { workspace } = await makeHarness(snapshot);

    expect(workspace.serialize().main).toEqual({
      id: "pane-real",
      type: "tabs",
      currentTab: 0,
      children: [mdLeaf("leaf-real", "real.md")],
    });

    act(() => workspace.closeLeaf(leaf("leaf-l")));
    expect(workspace.leftSplit.collapsed).toBe(true);
    expect(workspace.serialize().left.collapsed).toBe(true);
    expect(workspace.getLeafById("leaf-l")).toBeNull();
  });

  it("double-clicking a sash resets sibling dimensions equally; dragging commits percentages", async () => {
    const { workspace } = await makeHarness(roundTripSnapshot());
    const rootChildren = workspace.rootSplit.children;
    const tabsA = rootChildren[0] as WorkspaceTabs;
    const tabsB = rootChildren[1] as WorkspaceTabs;
    tabsA.dimension = 60;
    tabsB.dimension = 40;
    const sash = tabsA.resizeHandleEl;
    if (!sash) throw new Error("sash missing");

    act(() => {
      sash.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(tabsA.dimension).toBeNull();
    expect(tabsB.dimension).toBeNull();

    // Drag: stub the split width so jsdom geometry math is deterministic.
    Object.defineProperty(workspace.rootSplit.containerEl, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    tabsA.dimension = 50;
    tabsB.dimension = 50;
    act(() => {
      sash.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, bubbles: true }));
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(tabsA.dimension).toBeCloseTo(60);
    expect(tabsB.dimension).toBeCloseTo(40);
  });

  it("schedules a debounced v4 save through the persistence controller and flushes it", async () => {
    const { workspace, persistence, write } = await makeHarness(roundTripSnapshot());
    act(() => workspace.setActiveLeaf(leaf("leaf-a")));
    expect(persistence.isScheduled).toBe(true);
    expect(write).not.toHaveBeenCalled();

    await act(async () => {
      await workspace.flushSaveLayout();
    });
    expect(write).toHaveBeenCalledTimes(1);
    const saved = (write.mock.calls[0]?.[0] ?? {}) as WorkspaceSnapshotV4;
    expect(saved.version).toBe(4);
    expect(saved.active).toBe("leaf-a");
  });

  it("keeps mostRecentNavigationLeaf across non-navigation focus, restores it on Escape, and leaves Mod+W to the global keybindings", async () => {
    const { workspace } = await makeHarness(roundTripSnapshot());
    const leafA = leaf("leaf-a");
    const leafB = leaf("leaf-b");
    const leafL = leaf("leaf-l");
    expect(workspace.mostRecentNavigationLeaf).toBe(leafB);

    act(() => workspace.setActiveLeaf(leafL));
    expect(workspace.activeLeaf).toBe(leafL);
    expect(workspace.mostRecentNavigationLeaf).toBe(leafB);

    act(() => workspace.setActiveLeaf(leafA));
    expect(workspace.mostRecentNavigationLeaf).toBe(leafA);

    act(() => workspace.setActiveLeaf(leafL));
    act(() => {
      leafL.contentEl.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(workspace.activeLeaf).toBe(leafA);

    act(() => leafA.setPinned(true));
    const modW = new KeyboardEvent("keydown", {
      key: "w",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      leafA.contentEl.dispatchEvent(modW);
    });
    expect(modW.defaultPrevented).toBe(false);
    expect(leafA.pinned).toBe(true);
    expect(workspace.getLeafById("leaf-a")).toBe(leafA);

    act(() => workspace.closeActiveOrUnpin(leafA));
    expect(leafA.pinned).toBe(false);
    expect(workspace.getLeafById("leaf-a")).toBe(leafA);

    act(() => workspace.closeActiveOrUnpin(leafA));
    expect(workspace.getLeafById("leaf-a")).toBeNull();
  });

  it("LeafHistory navigates per leaf and survives moves; getLeaf respects pins and reuse", async () => {
    const { workspace } = await makeHarness(roundTripSnapshot());
    const leafB = leaf("leaf-b");
    const leafC = leaf("leaf-c");

    let fresh!: WorkspaceLeaf;
    act(() => {
      fresh = workspace.getLeaf({ viewType: "markdown" });
    });
    expect(fresh).not.toBe(leafB);
    expect(fresh.viewType).toBe("markdown");
    expect(leafB.state.path).toBe("b.md");
    let reused: WorkspaceLeaf | undefined;
    act(() => {
      reused = workspace.getLeaf({ viewType: "markdown" });
    });
    expect(reused).toBe(fresh);

    act(() => {
      leafC.navigate({ viewType: "markdown", state: { path: "x.md" } });
      leafC.navigate({ viewType: "markdown", state: { path: "y.md" } });
    });
    expect(leafC.history.current?.path).toBe("y.md");
    act(() => {
      expect(leafC.goBack()).toBe(true);
    });
    expect(leafC.state.path).toBe("x.md");
    expect(leafC.canGoForward()).toBe(true);
    act(() => {
      expect(leafC.goForward()).toBe(true);
    });
    expect(leafC.state.path).toBe("y.md");

    act(() => workspace.moveLeafToSide(leafC, "right"));
    expect(leafC.history.current?.path).toBe("y.md");
    expect(leafC.history.length).toBe(3);
    act(() => workspace.moveLeafToSide(leafC, "main"));
    act(() => {
      expect(leafC.goBack()).toBe(true);
    });
    expect(leafC.state.path).toBe("x.md");

    const snapshot = leafC.history.serialize();
    expect(snapshot.entries.map((entry) => entry.path)).toEqual([
      "c.md",
      "x.md",
      "y.md",
    ]);
    expect(snapshot.entries[snapshot.index]?.path).toBe("x.md");
  });

  it("keeps all stacked tabs mounted in flow with an overflow menu", async () => {
    const snapshot: WorkspaceSnapshotV4 = {
      version: 4,
      main: {
        id: "pane-stack",
        type: "tabs",
        currentTab: 1,
        stacked: true,
        children: [
          mdLeaf("leaf-1", "1.md"),
          mdLeaf("leaf-2", "2.md"),
          mdLeaf("leaf-3", "3.md"),
          mdLeaf("leaf-4", "4.md"),
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 300,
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
      active: "leaf-2",
    };
    const { workspace } = await makeHarness(snapshot);
    const tabs = workspace.rootSplit.children[0] as WorkspaceTabs;
    const leaf4 = leaf("leaf-4");

    expect(tabs.stacked).toBe(true);
    expect(tabs.getMountedLeaves().map((l) => l.id)).toEqual([
      "leaf-1",
      "leaf-2",
      "leaf-3",
      "leaf-4",
    ]);
    for (const l of tabs.leaves) {
      expect(l.containerEl.hidden).toBe(false);
    }
    expect(leaf4.contentEl.querySelector(".probe-view")).not.toBeNull();
    expect(leaf("leaf-1").contentEl.querySelector(".probe-view")).not.toBeNull();

    act(() => tabs.showOverflowMenu());
    const menu = harness?.host.querySelector(".workspace-tab-overflow-menu");
    expect(menu).not.toBeNull();
    expect(menu?.contains(tabs.headerEl)).toBe(false);
    expect(tabs.containerEl.contains(menu as unknown as Node)).toBe(true);
    const items = menu?.querySelectorAll("[data-leaf-id]");
    expect(items?.length).toBe(4);
    expect(menu?.querySelectorAll("[data-pane-action]").length).toBe(4);

    act(() => {
      items?.[3]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(tabs.currentTab).toBe(3);
    expect(harness?.host.querySelector(".workspace-tab-overflow-menu")).toBeNull();
    expect(leaf4.contentEl.querySelector(".probe-view")).not.toBeNull();
  });

  it("never re-invokes StrictMode effects when moving a leaf across panes or docks", async () => {
    const stats: ProbeStats = { mounts: new Map(), unmounts: new Map() };
    const ProbeView = createProbeView(stats);
    const events = new EventBus();
    const workspace = new Workspace({ events: createWorkspaceEventSink(events) });
    const host = document.createElement("div");
    const portalHost = document.createElement("div");
    document.body.append(host, portalHost);
    workspace.attachTo(host);

    const tabs = workspace.getLeaf().parent as WorkspaceTabs;
    const leafA = workspace.createLeaf("markdown", { path: "a.md" });
    const leafB = workspace.createLeaf("markdown", { path: "b.md" });
    tabs.insertChild(leafA);
    tabs.insertChild(leafB);

    const app = {
      views: {
        get: (type: string) => (type === "markdown" ? { component: ProbeView } : undefined),
      },
      events,
    };
    const root = createRoot(portalHost);
    await act(async () => {
      root.render(
        <StrictMode>
          <LeafPortalHost workspace={workspace} app={app} />
        </StrictMode>,
      );
    });

    const mountsBefore = stats.mounts.get(leafA.id);
    const unmountsBefore = stats.unmounts.get(leafA.id);
    expect(mountsBefore).toBe(2);
    expect(unmountsBefore).toBe(1);

    await act(async () => {
      workspace.moveLeafToSide(leafA, "right");
    });
    expect(stats.mounts.get(leafA.id)).toBe(mountsBefore);
    expect(stats.unmounts.get(leafA.id)).toBe(unmountsBefore);

    await act(async () => {
      workspace.splitLeafAt(tabs, leafA, "vertical", false);
    });
    expect(stats.mounts.get(leafA.id)).toBe(mountsBefore);
    expect(stats.unmounts.get(leafA.id)).toBe(unmountsBefore);

    await act(async () => {
      root.unmount();
    });
    workspace.dispose();
    host.remove();
    portalHost.remove();
  });
});
