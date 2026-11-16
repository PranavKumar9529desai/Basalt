/**
 * Window-edge chrome ownership.
 *
 * The right toggle has two legal hosts and exactly one mounts it: the
 * top-right pane header while the dock is closed, the right dock's top header
 * while it is open (Obsidian's updateFrameless re-parenting). The caption
 * inset follows the same owner.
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

  it("mounts one toggle in the top-right pane while the dock is closed", () => {
    setDock(true);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the toggle in the pane on Linux while the dock is open", () => {
    setDock(false);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the dock header toggle-free on Linux while it owns the inset", () => {
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={
          <>
            <RightDockControl owner="dock" />
            <CaptionInset owner="dock" />
          </>
        }
      />,
    );

    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(0);
    expect(container.querySelector("[data-caption-inset]")).not.toBeNull();
  });

  it("moves the toggle into the dock header on macOS while the dock is open", () => {
    document.documentElement.setAttribute("data-platform", "macos");
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={<RightDockControl owner="dock" />}
      />,
    );
    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(1);
    document.documentElement.removeAttribute("data-platform");
  });

  it("orders + before the chevron, the toggle, then the caption inset", () => {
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
        rightSlot={
          <>
            <RightDockControl owner="pane" />
            <CaptionInset owner="pane" />
          </>
        }
      />,
    );

    const plus = screen.getByRole("button", { name: "New note" });
    const chevron = screen.getByRole("button", { name: "Show all tabs" });
    const toggle = screen.getByRole("button", { name: "Expand right dock" });
    const inset = document.querySelector("[data-caption-inset]");
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(plus.compareDocumentPosition(chevron) & FOLLOWING).toBe(FOLLOWING);
    expect(chevron.compareDocumentPosition(toggle) & FOLLOWING).toBe(FOLLOWING);
    expect(
      inset && toggle.compareDocumentPosition(inset) & FOLLOWING,
    ).toBe(FOLLOWING);
  });

  it("hides the new-note button while the pane has no tabs", () => {
    const { queryByRole } = render(<TabsBar tabs={[]} onCreateTab={noop} />);
    expect(queryByRole("button", { name: "New note" })).toBeNull();
  });
});
