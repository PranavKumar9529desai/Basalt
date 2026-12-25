import { describe, expect, it, vi } from "vitest";
import {
  createGraphLeafState,
  DEFAULT_GRAPH_CONTROLS,
  sanitizeGraphControls,
} from "./graphLeafState";

describe("createGraphLeafState", () => {
  it("isolates state across multiple graph leaf instances", () => {
    const globalLeaf = createGraphLeafState({ query: "tag:global" });
    const localLeaf = createGraphLeafState({
      local: true,
      localRoot: "notes/Alpha.md",
      localDepth: 2,
    });

    globalLeaf.setQuery("tag:updated");
    localLeaf.setLocalDepth(3);

    expect(globalLeaf.getState().local).toBe(false);
    expect(globalLeaf.getState().query).toBe("tag:updated");
    expect(localLeaf.getState().local).toBe(true);
    expect(localLeaf.getState().localRoot).toBe("notes/Alpha.md");
    expect(localLeaf.getState().localDepth).toBe(3);

    expect(localLeaf.toViewState()).toMatchObject({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
      localDepth: 3,
    });
  });

  it("sanitizes invalid initial control values", () => {
    const sanitized = sanitizeGraphControls({
      layoutMode: "invalid" as unknown as "auto",
      localDepth: 99,
      repelStrength: -5,
      linkDistance: 10,
      linkStrength: 0,
      centerStrength: -1,
      colorGroups: [{ id: "g1", query: "tag:a", color: "#112233" }],
    });

    expect(sanitized.layoutMode).toBe(DEFAULT_GRAPH_CONTROLS.layoutMode);
    expect(sanitized.localDepth).toBe(5);
    expect(sanitized.repelStrength).toBe(DEFAULT_GRAPH_CONTROLS.repelStrength);
    expect(sanitized.linkDistance).toBe(DEFAULT_GRAPH_CONTROLS.linkDistance);
    expect(sanitized.linkStrength).toBe(DEFAULT_GRAPH_CONTROLS.linkStrength);
    expect(sanitized.centerStrength).toBe(DEFAULT_GRAPH_CONTROLS.centerStrength);
    expect(sanitized.colorGroups).toEqual([
      { id: "g1", query: "tag:a", color: "#112233" },
    ]);
  });

  it("notifies subscribers with next and previous snapshots and resets cleanly", () => {
    const state = createGraphLeafState();
    const listener = vi.fn();
    const unsub = state.subscribe(listener);

    state.setQuery("path:projects");
    expect(listener).toHaveBeenCalledTimes(1);
    const [next, prev] = listener.mock.calls[0]!;
    expect(prev.query).toBe("");
    expect(next.query).toBe("path:projects");
    expect(state.signal.peek().query).toBe("path:projects");

    state.setColorGroups([{ id: "g1", query: "tag:x", color: "#ff0000" }]);
    state.resetControls();
    expect(state.getState()).toEqual(DEFAULT_GRAPH_CONTROLS);

    unsub();
    state.setQuery("ignored");
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
