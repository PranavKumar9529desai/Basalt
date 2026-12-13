import { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import type { WorkspaceSnapshotV4 } from "../persistence/schema";
import { LeafPortalHost } from "./LeafPortalHost";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface Harness {
  workspace: Workspace;
  root: Root;
  host: HTMLDivElement;
  portalHostEl: HTMLDivElement;
  renders: Map<string, number>;
  mounts: Map<string, number>;
}

let harness: Harness | null = null;

function snapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        {
          id: "leaf-a",
          type: "leaf",
          state: { type: "markdown", state: { path: "a.md" } },
        },
        {
          id: "leaf-b",
          type: "leaf",
          state: { type: "markdown", state: { path: "b.md" } },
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
      width: 280,
      children: [],
    },
    active: "leaf-a",
  };
}

function makeHarness(): Harness {
  const renders = new Map<string, number>();
  const mounts = new Map<string, number>();
  function ProbeView({ leaf }: { leaf: WorkspaceLeaf }): ReactNode {
    renders.set(leaf.id, (renders.get(leaf.id) ?? 0) + 1);
    useEffect(() => {
      mounts.set(leaf.id, (mounts.get(leaf.id) ?? 0) + 1);
    }, [leaf.id]);
    return <div className="probe-view">{leaf.getTitle()}</div>;
  }

  const workspace = new Workspace({
    views: { isNavigation: () => true },
  });
  const host = document.createElement("div");
  document.body.append(host);
  workspace.attachTo(host);
  act(() => workspace.hydrate(snapshot()));

  const portalHostEl = document.createElement("div");
  document.body.append(portalHostEl);
  const root = createRoot(portalHostEl);
  const app = { views: { get: () => ({ component: ProbeView }) } };
  act(() => {
    root.render(<LeafPortalHost workspace={workspace} app={app} />);
  });
  harness = { workspace, root, host, portalHostEl, renders, mounts };
  return harness;
}

afterEach(() => {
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
});
