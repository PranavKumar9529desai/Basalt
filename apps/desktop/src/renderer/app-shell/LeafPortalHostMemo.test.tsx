import { act, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Workspace,
  WorkspaceTabs,
  type WorkspaceLeaf,
  type WorkspaceSnapshotV4,
} from "../features/workspace";
import { createWorkspaceEventSink, EventBus } from "../shared/app";
import { LeafPortalHost, type LeafPortalHostProps } from "./LeafPortalHost";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface Harness {
  workspace: Workspace;
  root: Root;
  host: HTMLDivElement;
  portalHostEl: HTMLDivElement;
  renders: Map<string, number>;
  mounts: Map<string, number>;
  unmounts: Map<string, number>;
}

let harness: Harness | null = null;

function leafNode(id: string, path: string) {
  return {
    id,
    type: "leaf" as const,
    state: { type: "markdown", state: { path } },
  };
}

function emptyDock(side: "left" | "right"): WorkspaceSnapshotV4["right"] {
  return {
    id: `sidedock-${side}`,
    type: "split",
    direction: "vertical",
    collapsed: side === "right",
    width: 280,
    children: [],
  };
}

function defaultSnapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [leafNode("leaf-a", "a.md"), leafNode("leaf-b", "b.md")],
    },
    left: emptyDock("left"),
    right: emptyDock("right"),
    active: "leaf-a",
  };
}

function tenLeafSnapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: Array.from({ length: 10 }, (_, index) =>
        leafNode(`leaf-${index}`, `${index}.md`),
      ),
    },
    left: emptyDock("left"),
    right: emptyDock("right"),
    active: "leaf-0",
  };
}

function dockSnapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [leafNode("leaf-main", "main.md")],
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
          children: [leafNode("leaf-a", "a.md")],
        },
      ],
    },
    right: emptyDock("right"),
    active: "leaf-a",
  };
}

function makeHarness(
  workspaceSnapshot: WorkspaceSnapshotV4 = defaultSnapshot(),
  options: { renderLeafHeader?: LeafPortalHostProps["renderLeafHeader"] } = {},
): Harness {
  const renders = new Map<string, number>();
  const mounts = new Map<string, number>();
  const unmounts = new Map<string, number>();
  function ProbeView({ leaf }: { leaf: WorkspaceLeaf }): ReactNode {
    const [count, setCount] = useState(0);
    renders.set(leaf.id, (renders.get(leaf.id) ?? 0) + 1);
    useEffect(() => {
      mounts.set(leaf.id, (mounts.get(leaf.id) ?? 0) + 1);
      return () => {
        unmounts.set(leaf.id, (unmounts.get(leaf.id) ?? 0) + 1);
      };
    }, [leaf.id]);
    return (
      <div className="probe-view">
        <button
          type="button"
          className="probe-increment"
          onClick={() => setCount((value) => value + 1)}
        >
          {count}
        </button>
        {leaf.getTitle()}
      </div>
    );
  }

  const events = new EventBus();
  const workspace = new Workspace({
    views: { isNavigation: () => true },
    events: createWorkspaceEventSink(events),
  });
  const host = document.createElement("div");
  document.body.append(host);
  workspace.attachTo(host);
  act(() => workspace.hydrate(workspaceSnapshot));

  const portalHostEl = document.createElement("div");
  document.body.append(portalHostEl);
  const root = createRoot(portalHostEl);
  const app = {
    views: { get: () => ({ component: ProbeView }) },
    events,
  };
  act(() => {
    root.render(
      <LeafPortalHost
        workspace={workspace}
        app={app}
        renderLeafHeader={options.renderLeafHeader}
      />,
    );
  });
  harness = {
    workspace,
    root,
    host,
    portalHostEl,
    renders,
    mounts,
    unmounts,
  };
  return harness;
}

afterEach(() => {
  vi.restoreAllMocks();
  if (!harness) return;
  const current = harness;
  harness = null;
  act(() => current.root.unmount());
  current.workspace.dispose();
  current.host.remove();
  current.portalHostEl.remove();
});

describe("LeafPortalHost memoization", () => {
  it("skips re-rendering unchanged leaves on unrelated workspace changes", () => {
    const { workspace, renders, mounts } = makeHarness();
    const leafA = workspace.getLeafById("leaf-a");
    const leafB = workspace.getLeafById("leaf-b");
    if (!leafA || !leafB) throw new Error("missing leaf");

    const rendersA = renders.get("leaf-a") ?? 0;
    expect(rendersA).toBeGreaterThan(0);
    expect(mounts.get("leaf-a")).toBe(1);

    act(() => workspace.setActiveLeaf(leafB));
    expect(renders.get("leaf-a")).toBe(rendersA);
    expect(mounts.get("leaf-a")).toBe(1);

    act(() => workspace.setActiveLeaf(leafA));
    expect(renders.get("leaf-a")).toBe(rendersA);
  });

  it("re-renders a leaf when its view type changes", () => {
    const { workspace, renders } = makeHarness();
    const leafA = workspace.getLeafById("leaf-a");
    if (!leafA) throw new Error("missing leaf");

    const before = renders.get("leaf-a") ?? 0;
    act(() => leafA.setViewState({ type: "canvas" }));
    expect(renders.get("leaf-a")).toBeGreaterThan(before);
  });

  it("re-renders a leaf when its own state changes under the same title", () => {
    const { workspace, renders } = makeHarness();
    const leafA = workspace.getLeafById("leaf-a");
    if (!leafA) throw new Error("missing leaf");

    const before = renders.get("leaf-a") ?? 0;
    act(() =>
      leafA.setViewState({ state: { path: "a.md", viewMode: "reading" } }),
    );
    expect(renders.get("leaf-a")).toBeGreaterThan(before);
  });

  it("bumps stateVersion on title, pin, view-state, and history changes", () => {
    const { workspace } = makeHarness();
    const leafA = workspace.getLeafById("leaf-a");
    if (!leafA) throw new Error("missing leaf");

    const initial = leafA.stateVersion;
    act(() => leafA.setTitle("Renamed"));
    expect(leafA.stateVersion).toBeGreaterThan(initial);

    const titled = leafA.stateVersion;
    act(() => leafA.setPinned(true));
    expect(leafA.stateVersion).toBeGreaterThan(titled);

    const pinned = leafA.stateVersion;
    act(() =>
      leafA.setViewState({ state: { path: "a.md", viewMode: "reading" } }),
    );
    expect(leafA.stateVersion).toBeGreaterThan(pinned);

    act(() =>
      leafA.navigate({ viewType: "markdown", state: { path: "b.md" } }),
    );
    const applied = leafA.stateVersion;
    act(() => {
      leafA.goBack();
    });
    expect(leafA.stateVersion).toBeGreaterThan(applied);
  });

  it("switches the active tab in a ten-leaf pane without re-rendering other views or serializing state", () => {
    const { workspace, renders } = makeHarness(tenLeafSnapshot());
    const tabs = workspace.rootSplit.children[0];
    if (!(tabs instanceof WorkspaceTabs)) throw new Error("missing pane");
    const before = new Map(renders);
    const stringify = vi.spyOn(JSON, "stringify");

    act(() => tabs.setCurrentTab(5));

    expect(tabs.currentTab).toBe(5);
    expect(stringify).not.toHaveBeenCalled();
    for (const [id, count] of before) {
      expect(renders.get(id)).toBe(count);
    }
  });

  it("keeps a stateful leaf mounted across left -> root -> right while its header toggles", () => {
    const { workspace, mounts, unmounts } = makeHarness(dockSnapshot(), {
      renderLeafHeader: (leaf) => <div data-probe-header={leaf.id} />,
    });
    const leafA = workspace.getLeafById("leaf-a");
    if (!leafA) throw new Error("missing leaf");
    const header = () =>
      leafA.viewHeaderEl.querySelector("[data-probe-header]");
    const increment = () =>
      leafA.contentEl.querySelector<HTMLButtonElement>(".probe-increment");

    expect(leafA.isInSidedock()).toBe(true);
    expect(header()).toBeNull();
    const button = increment();
    if (!button) throw new Error("probe button missing");
    act(() => button.click());
    expect(increment()?.textContent).toBe("1");

    act(() => workspace.moveLeafToSide(leafA, "main"));
    expect(leafA.isInSidedock()).toBe(false);
    expect(header()).not.toBeNull();
    expect(increment()?.textContent).toBe("1");

    act(() => workspace.moveLeafToSide(leafA, "right"));
    expect(leafA.isInSidedock()).toBe(true);
    expect(header()).toBeNull();
    expect(increment()?.textContent).toBe("1");
    expect(mounts.get("leaf-a")).toBe(1);
    expect(unmounts.get("leaf-a") ?? 0).toBe(0);
  });

  it("re-renders a leaf on setViewState after re-hydrating the same leaf id and strips persisted docEpoch", () => {
    const snap = defaultSnapshot();
    const firstLeaf =
      snap.main.type === "tabs" ? snap.main.children[0] : undefined;
    if (firstLeaf) firstLeaf.state.state = { path: "a.md", docEpoch: 1 };
    const { workspace, renders } = makeHarness(snap);

    // Second hydrate with the exact same leaf id (mirrors StrictMode remount
    // or a subsequent layout hydration) replaces the WorkspaceLeaf instance.
    act(() => workspace.hydrate(snap));
    const rehydrated = workspace.getLeafById("leaf-a");
    if (!rehydrated) throw new Error("missing rehydrated leaf");
    expect(rehydrated.state.docEpoch).toBeUndefined();

    const before = renders.get("leaf-a") ?? 0;
    act(() =>
      rehydrated.setViewState({ state: { path: "b.md", docEpoch: 1 } }),
    );
    expect(renders.get("leaf-a")).toBeGreaterThan(before);
    expect(rehydrated.state.path).toBe("b.md");
  });
});
