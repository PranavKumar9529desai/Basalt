/**
 * Window chrome ownership.
 *
 * A 2-pane split shipped two right-dock toggles and two caption gutters, both
 * driven by the same `docks.right.collapsed` boolean: the toggle was mounted
 * inside the per-pane tab strip. These tests pin the ownership instead of the
 * pixels — window chrome is rendered once by the frame, never by a pane.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkspaceFrame } from "@workspace/ui/components/workspace-frame";
import { useTabsStore } from "../features/tabs";
import { BandTrailingGap } from "./BandEdgeGaps";
import { PaneTopBar } from "./PaneTopBar";
import { RightDockToggle } from "./RightDockToggle";

const noop = () => {};

function pane(id: string, edge: { isTopLeft?: boolean; isTopRight?: boolean } = {}) {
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

describe("workspace chrome ownership", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
  });

  afterEach(cleanup);

  it("mounts exactly one right-dock toggle for a two-pane split", () => {
    render(
      <WorkspaceFrame
        ribbon={null}
        leftDock={null}
        rightDock={null}
        bandTrailing={<RightDockToggle />}
        panes={
          <div className="flex">
            {pane("pane-1", { isTopLeft: true })}
            {pane("pane-2", { isTopRight: true })}
          </div>
        }
      />,
    );

    expect(
      document.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(1);
  });

  it("never renders the dock toggle inside a pane", () => {
    render(
      <div className="flex">
        {pane("pane-1", { isTopLeft: true })}
        {pane("pane-2", { isTopRight: true })}
      </div>,
    );

    expect(
      document.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(0);
  });

  it("reserves the band trailing gutter only for the top-right pane", () => {
    useTabsStore.setState((s) => ({
      docks: {
        ...s.docks,
        right: { ...(s.docks.right ?? { width: 240, groups: [], tabs: {} }), collapsed: true },
      } as typeof s.docks,
    }));

    const { container, rerender } = render(
      <div className="flex">
        {pane("pane-1", { isTopLeft: true })}
        {pane("pane-2", { isTopRight: true })}
      </div>,
    );
    expect(container.querySelectorAll("[data-band-trailing-gap]")).toHaveLength(1);

    rerender(
      <div className="flex">
        {pane("pane-1", { isTopLeft: true })}
        {pane("pane-2")}
      </div>,
    );
    expect(container.querySelectorAll("[data-band-trailing-gap]")).toHaveLength(0);
  });

  it("drops the gutter once the right dock is open (the dock owns the cell)", () => {
    const { container } = render(<BandTrailingGap enabled />);
    expect(container.querySelectorAll("[data-band-trailing-gap]")).toHaveLength(1);

    useTabsStore.setState((s) => ({
      docks: {
        ...s.docks,
        right: { ...(s.docks.right ?? { width: 240, groups: [], tabs: {} }), collapsed: false },
      } as typeof s.docks,
    }));

    cleanup();
    const next = render(<BandTrailingGap enabled />);
    expect(next.container.querySelectorAll("[data-band-trailing-gap]")).toHaveLength(0);
  });
});
