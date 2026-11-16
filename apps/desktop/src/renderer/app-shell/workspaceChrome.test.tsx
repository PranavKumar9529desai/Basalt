/**
 * Window-edge chrome ownership.
 *
 * The right-dock toggle lives in the top-right pane header in both dock states:
 * opening the dock only moves the window's right edge, not the control. The
 * caption inset follows the edge — pane while the dock is closed, the dock's
 * top group while it is open. These tests pin that cardinality and host.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DockGroupStrip } from "@workspace/ui/components/dock";
import { TabsBar } from "@workspace/ui/components/tabs";
import { useTabsStore } from "../features/tabs";
import { CaptionInset, RightDockControl } from "./DockControl";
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
    <div className="flex">
      {pane("pane-1", { isTopLeft: true })}
      {pane("pane-2", { isTopRight: true })}
    </div>,
  );
}

describe("workspace edge chrome ownership", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
  });

  afterEach(cleanup);

  it("mounts one right-dock toggle inside the top-right pane while the dock is closed", () => {
    setDock(true);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the toggle in the pane — never in the dock — while the dock is open", () => {
    setDock(false);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("moves only the caption inset into the dock's top group", () => {
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={<CaptionInset />}
      />,
    );

    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(0);
    expect(container.querySelector("[data-caption-inset]")).not.toBeNull();
  });

  it("places + after the strip, the tab-list chevron after it, and the toggle last", () => {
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
        rightSlot={<RightDockControl />}
      />,
    );

    const plus = screen.getByRole("button", { name: "New note" });
    const chevron = screen.getByRole("button", { name: "Show all tabs" });
    const toggle = screen.getByRole("button", { name: "Expand right dock" });
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(plus.compareDocumentPosition(chevron) & FOLLOWING).toBe(FOLLOWING);
    expect(chevron.compareDocumentPosition(toggle) & FOLLOWING).toBe(FOLLOWING);
  });

  it("hides the new-note button while the pane has no tabs", () => {
    const { queryByRole } = render(<TabsBar tabs={[]} onCreateTab={noop} />);
    expect(queryByRole("button", { name: "New note" })).toBeNull();
  });
});
