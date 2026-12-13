/**
 * Stacked-pane windowing — the successor to the deleted DeferredView
 * placeholder: distant tabs in a stacked pane stay unmounted (spine
 * proxies in the header) until focus moves next to them.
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

describe("stacked pane deferred leaves", () => {
  afterEach(() => cleanup());

  it("mounts only the active leaf and its immediate neighbours", () => {
    const workspace = new Workspace();
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    render(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    expect(screen.getByTestId("view-l1")).toBeDefined();
    expect(screen.getByTestId("view-l2")).toBeDefined();
    expect(screen.queryByTestId("view-l3")).toBeNull();
    expect(screen.queryByTestId("view-l4")).toBeNull();
    workspace.dispose();
  });

  it("mounts a distant leaf once focus moves next to it", () => {
    const workspace = new Workspace();
    workspace.hydrate(stackedSnapshot(0));
    workspace.attachTo(document.body);
    const { rerender } = render(
      <LeafPortalHost workspace={workspace} app={fakeApp} />,
    );
    expect(screen.queryByTestId("view-l4")).toBeNull();

    const l4 = workspace.getLeafById("l4");
    expect(l4).not.toBeNull();
    workspace.setActiveLeaf(l4, { focus: false });
    rerender(<LeafPortalHost workspace={workspace} app={fakeApp} />);

    expect(screen.getByTestId("view-l4")).toBeDefined();
    expect(screen.queryByTestId("view-l1")).toBeNull();
    workspace.dispose();
  });
});
