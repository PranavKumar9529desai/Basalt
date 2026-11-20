/**
 * Re-render scope for the split layout (ADR-043).
 *
 * Measures what the shell promises: mutating one pane must not render its
 * siblings. The instrument is a plain per-pane render counter incremented by
 * the `renderView` callback, which the leaf invokes exactly once per render.
 *
 * Deliberately NOT React `<Profiler>`: `onRender` only fires per commit and
 * reports self-timed durations, neither of which says *which* pane rendered.
 * A counter says that directly and cannot flake.
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Pane renders keyed by pane id. */
const paneRenders = new Map<string, number>();

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
  viewStateRegistry: { harvest: () => undefined, register: () => ({ dispose: () => {} }) },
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

  const mountTree = () =>
    render(
      <PaneRenderer
        nodeId={useTabsStore.getState().root.id}
        renderView={view}
      />,
    );

  it("does not render sibling panes when one pane's tab is added", () => {
    act(() => {
      const s = useTabsStore.getState();
      s.openTab({ path: "a.md" });
      s.openTab({ path: "b.md" });
      s.splitActivePane("vertical");
    });

    mountTree();
    const [left, right] = paneIds();
    const rightBefore = paneRenders.get(right) ?? 0;
    expect(rightBefore).toBeGreaterThan(0);

    act(() => {
      useTabsStore.getState().activatePane(left);
      useTabsStore.getState().openTab({ path: "c.md" });
    });

    // The untouched pane must not render again. A coarse `s.root` subscription
    // plus a non-memoized leaf makes this fail.
    expect(paneRenders.get(right) ?? 0).toBe(rightBefore);
    expect(paneIds()).toHaveLength(2);
  });

  it("renders no pane when an unrelated store slice changes", () => {
    act(() => {
      useTabsStore.getState().openTab({ path: "a.md" });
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
