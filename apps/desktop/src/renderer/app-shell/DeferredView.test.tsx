/**
 * Stacked-pane windowing contract: every tab in a stacked pane stays mounted
 * and in flow; selection changes update the active leaves and scroll without
 * per-scroll culling toggles.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Workspace } from "../features/workspace";
import { createWorkspaceEventSink, EventBus } from "../shared/app";
import { LeafPortalHost } from "./LeafPortalHost";

function leaf(id: string) {
  return {
    id,
    type: "leaf" as const,
    state: { type: "markdown", state: { path: `${id}.md`, title: id } },
  };
}

function stackedSnapshot(
  currentTab: number,
): Parameters<Workspace["hydrate"]>[0] {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab,
      stacked: true,
      children: [leaf("l1"), leaf("l2"), leaf("l3"), leaf("l4")],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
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
    active: "l1",
  };
}

const events = new EventBus();
const fakeApp = {
  views: {
    get: () => ({
      component: ({ leaf: viewLeaf }: { leaf: { id: string } }) => (
        <div data-testid={`view-${viewLeaf.id}`}>{viewLeaf.id}</div>
      ),
    }),
  },
  events,
};

function scrollPaneBody(workspace: Workspace, leafId: string, left: number) {
  const bodyEl = workspace.getLeafById(leafId)!.containerEl.parentElement!;
  bodyEl.scrollLeft = left;
  bodyEl.dispatchEvent(new Event("scroll"));
}

function isCulled(workspace: Workspace, leafId: string): boolean {
  return workspace
    .getLeafById(leafId)!
    .containerEl.classList.contains("is-hidden");
}

describe("stacked pane leaves", () => {
  afterEach(() => cleanup());

  it("mounts every stacked leaf and scrolls without culling toggles", () => {
    const workspace = new Workspace({ events: createWorkspaceEventSink(events) });
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    render(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    for (const id of ["l1", "l2", "l3", "l4"]) {
      expect(screen.getByTestId(`view-${id}`)).toBeDefined();
      expect(isCulled(workspace, id)).toBe(false);
    }

    scrollPaneBody(workspace, "l1", 1600);
    for (const id of ["l1", "l2", "l3", "l4"]) {
      expect(isCulled(workspace, id)).toBe(false);
      expect(workspace.getLeafById(id)!.containerEl.hidden).toBe(false);
    }
    workspace.dispose();
  });

  it("keeps the previous leaf mounted and visible only through active classes when focus moves", () => {
    const workspace = new Workspace({ events: createWorkspaceEventSink(events) });
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    render(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    const l4 = workspace.getLeafById("l4");
    expect(l4).not.toBeNull();
    workspace.setActiveLeaf(l4, { focus: false });

    expect(screen.getByTestId("view-l4")).toBeDefined();
    expect(isCulled(workspace, "l4")).toBe(false);
    expect(isCulled(workspace, "l1")).toBe(false);
    expect(workspace.getLeafById("l1")!.containerEl.hidden).toBe(false);
    expect(l4?.containerEl.classList.contains("mod-active")).toBe(true);
    expect(workspace.getLeafById("l1")!.containerEl.classList.contains("mod-active")).toBe(false);
    workspace.dispose();
  });
});
