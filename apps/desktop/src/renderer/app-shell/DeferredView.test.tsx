/**
 * Stacked-pane windowing contract: every tab in a stacked pane stays mounted
 * and in flow (the horizontal track needs their geometry), and off-screen
 * panes are culled with `.is-hidden` instead of being unmounted. This
 * replaced the old DeferredView placeholder; the active leaf and its
 * immediate neighbour stay visible, distant panes are culled.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LeafPortalHost, Workspace } from "../features/workspace";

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

const fakeApp = {
  views: {
    get: () => ({
      component: ({ leaf }: { leaf: { id: string } }) => (
        <div data-testid={`view-${leaf.id}`}>{leaf.id}</div>
      ),
    }),
  },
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

describe("stacked pane deferred leaves", () => {
  afterEach(() => cleanup());

  it("mounts every stacked leaf and culls only the off-screen ones", () => {
    const workspace = new Workspace();
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    render(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    // Keeping the leaves mounted is the point: their DOM stays in the
    // horizontal track so stacked scroll geometry can measure it.
    for (const id of ["l1", "l2", "l3", "l4"]) {
      expect(screen.getByTestId(`view-${id}`)).toBeDefined();
    }

    scrollPaneBody(workspace, "l1", 0);
    expect(isCulled(workspace, "l1")).toBe(false);
    expect(isCulled(workspace, "l2")).toBe(false);
    expect(isCulled(workspace, "l3")).toBe(true);
    expect(isCulled(workspace, "l4")).toBe(true);
    workspace.dispose();
  });

  it("culls the previously active leaf once focus moves to a distant one", () => {
    const workspace = new Workspace();
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    const { rerender } = render(
      <LeafPortalHost workspace={workspace} app={fakeApp} />,
    );
    expect(isCulled(workspace, "l4")).toBe(true);

    const l4 = workspace.getLeafById("l4");
    expect(l4).not.toBeNull();
    workspace.setActiveLeaf(l4, { focus: false });
    rerender(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    // Scrolled to the right edge, where the newly active pane sits.
    scrollPaneBody(workspace, "l4", 2040);
    expect(screen.getByTestId("view-l4")).toBeDefined();
    expect(isCulled(workspace, "l4")).toBe(false);
    expect(isCulled(workspace, "l1")).toBe(true);
    workspace.dispose();
  });
});
