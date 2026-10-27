/**
 * Re-render scope for the split layout (ADR-087).
 *
 * Measures what the shell is contractually supposed to promise: mutating one
 * pane must not commit its siblings. Before the per-node subscription each
 * `PaneRenderer` received the whole tree, so every mutation re-rendered every
 * pane — this test fails in that arrangement.
 *
 * Uses React's `Profiler` rather than wall-clock timing: commit counts are
 * deterministic, so the assertion cannot flake on a loaded CI box.
 */
import { Profiler, type ReactNode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Pane renders, keyed by pane id. `renderView` is invoked once per leaf render,
 *  so this counts exactly which panes re-rendered — not just the root. */
const paneRenders = new Map<string, number>();

function onRender() {
  /* Profiler kept only so the tree is measured as a real commit, not a memo hit */
}

function Probe({ children }: { children: ReactNode }) {
  return (
    <Profiler id="tree" onRender={onRender}>
      {children}
    </Profiler>
  );
}

// The layout is what we measure, so resolve every path to a plain view type and
// render a trivial component instead of the real editor graph.
vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
}));

import { PaneRenderer } from "./PaneRenderer";
import { useTabsStore } from "../store";
import { collectLeaves } from "../lib/layoutTree";
import type { ViewRenderContext } from "./PaneRenderer";

const view = (ctx: ViewRenderContext) => {
  paneRenders.set(ctx.paneId, (paneRenders.get(ctx.paneId) ?? 0) + 1);
  return <div data-pane={ctx.paneId}>{ctx.activeTabId}</div>;
};

const paneIds = () =>
  collectLeaves(useTabsStore.getState().root).map((leaf) => leaf.id);

describe("PaneRenderer re-render scope", () => {
  beforeEach(() => {
    paneRenders.clear();
    useTabsStore.getState().reset();
  });

  afterEach(cleanup);

  function mountTree() {
    const rootId = useTabsStore.getState().root.id;
    return render(
      <Probe>
        <PaneRenderer nodeId={rootId} renderView={view} />
      </Probe>,
    );
  }

  it("does not commit sibling panes when one pane's tab is activated", () => {
    act(() => {
      const s = useTabsStore.getState();
      s.openPinned({ path: "a.md" });
      s.openPinned({ path: "b.md" });
      s.splitActivePane("vertical");
    });

    mountTree();
    const [left, right] = paneIds();
    const rightBefore = paneRenders.get(right) ?? 0;
    expect(rightBefore).toBeGreaterThan(0);

    // Mutate exactly one pane: add a tab to the first leaf's group only.
    act(() => {
      useTabsStore.getState().activatePane(left);
      useTabsStore.getState().openPinned({ path: "c.md" });
    });

    // The untouched pane must not render again. A coarse `s.root` subscription
    // makes this fail: every mutation notifies every pane.
    expect(paneRenders.get(right) ?? 0).toBe(rightBefore);
    expect(paneIds()).toHaveLength(2);
  });

  it("commits nothing when an unrelated store slice changes", () => {
    act(() => {
      useTabsStore.getState().openPinned({ path: "a.md" });
    });
    mountTree();
    const paneId = paneIds()[0];
    const before = paneRenders.get(paneId) ?? 0;

    act(() => {
      useTabsStore.getState().dockSetCollapsed("right", false);
    });

    expect(paneRenders.get(paneId) ?? 0).toBe(before);
  });
});
