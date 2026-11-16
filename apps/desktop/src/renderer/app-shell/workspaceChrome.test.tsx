/**
 * Window-edge chrome ownership.
 *
 * The right-dock toggle is a window control in the fixed titlebar overlay:
 * mounted once, always beside the caption buttons, never inside a tab strip or
 * a dock header. The header on the trailing edge reserves the overlay width
 * with an edge gutter.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DockGroupStrip } from "@workspace/ui/components/dock";
import { TabsBar } from "@workspace/ui/components/tabs";
import { WorkspaceFrame } from "@workspace/ui/components/workspace-frame";
import { useTabsStore } from "../features/tabs";
import { RightDockControl, RightEdgeGutter } from "./DockControl";
import { PaneTopBar } from "./PaneTopBar";

const noop = () => {};

function pane(
  id: string,
  edge: { isTopLeft?: boolean; isTopRight?: boolean } = {},
) {
  return (
    <PaneTopBar
      paneId={id}
      onSelectTab={noop}
      onCloseTab={noop}
      onPinToggle={noop}
      {...edge}
    />
  );
}

function setDock(collapsed: boolean) {
  useTabsStore.setState((s) => ({
    docks: {
      ...s.docks,
      right: {
        ...(s.docks.right ?? { width: 300, groups: [], tabs: {} }),
        collapsed,
      },
    } as typeof s.docks,
  }));
}

function renderPanes() {
  return render(
    <WorkspaceFrame
      ribbon={null}
      leftDock={null}
      rightDock={null}
      captions={<RightDockControl />}
      panes={
        <div className="flex">
          {pane("pane-1", { isTopLeft: true })}
          {pane("pane-2", { isTopRight: true })}
        </div>
      }
    />,
  );
}

describe("workspace edge chrome ownership", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
  });

  afterEach(cleanup);

  it("mounts the toggle once in the window frame, not in a pane", () => {
    setDock(true);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the toggle in the frame while the dock is open", () => {
    setDock(false);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("reserves the overlay width in the dock's top group, without mounting a toggle", () => {
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={<RightEdgeGutter owner="dock" />}
      />,
    );

    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(0);
    expect(container.querySelector("[data-edge-gutter]")).not.toBeNull();
  });

  it("places + before the tab-list chevron and the edge gutter last", () => {
    setDock(true);
    render(
      <TabsBar
        tabs={[
          {
            id: "tab-1",
            title: "Note",
            isActive: true,
            canClose: true,
          },
        ]}
        onCreateTab={noop}
        rightSlot={<RightEdgeGutter owner="pane" />}
      />,
    );

    const plus = screen.getByRole("button", { name: "New note" });
    const chevron = screen.getByRole("button", { name: "Show all tabs" });
    const gutter = document.querySelector("[data-edge-gutter]");
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(plus.compareDocumentPosition(chevron) & FOLLOWING).toBe(FOLLOWING);
    expect(
      gutter && chevron.compareDocumentPosition(gutter) & FOLLOWING,
    ).toBe(FOLLOWING);
  });

  it("hides the new-note button while the pane has no tabs", () => {
    const { queryByRole } = render(<TabsBar tabs={[]} onCreateTab={noop} />);
    expect(queryByRole("button", { name: "New note" })).toBeNull();
  });
});
