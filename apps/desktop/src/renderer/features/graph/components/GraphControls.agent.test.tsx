/**
 * Agent snapshot seam for GraphControls naming: per-group filter/remove
 * labels, the filters search labelled, and Remove gated behind its
 * confirm sentence. The native color input does not register with the
 * agent runtime, so its label is asserted at the DOM seam.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import {
  createGraphLeafStore,
  GraphLeafContext,
} from "../store/graphLeafStore";
import { GraphControls } from "./GraphControls";

let approved = true;
const agent = createAgent({ allow: () => approved });

function live(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

afterEach(() => {
  approved = true;
});

describe("GraphControls agent snapshot", () => {
  it("labels group controls per index and gates Remove", async () => {
    const store = createGraphLeafStore({
      colorGroups: [{ id: "g1", query: "tag:work", color: "#112233" }],
    });
    render(
      <GraphLeafContext.Provider value={store}>
        <GraphControls onAnimate={vi.fn()} />
      </GraphLeafContext.Provider>,
    );

    expect(live("Search files")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Groups" }));

    const labels = agent
      .snapshot()
      .filter((item) => !item.offPage)
      .map((item) => item.label);
    expect(labels).toContain("Filter for color group 1");
    expect(labels).toContain("Remove color group 1");
    expect(screen.getByLabelText("Color for group 1")).toBeTruthy();

    const remove = live("Remove color group 1")!;
    expect(remove.confirm).toBe('Deletes the color group for "tag:work"');

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: remove.ref, action: "press" }],
    });
    expect(refused.ok).toBe(false);
    expect(store.getState().colorGroups).toHaveLength(1);

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: remove.ref, action: "press" }],
    });
    expect(confirmed.ok).toBe(true);
    expect(store.getState().colorGroups).toHaveLength(0);
  });

  it("exposes Overview landmarks and Label halo toggles in Display", async () => {
    const store = createGraphLeafStore();
    render(
      <GraphLeafContext.Provider value={store}>
        <GraphControls onAnimate={vi.fn()} />
      </GraphLeafContext.Provider>,
    );

    const landmarks = live("Overview landmarks")!;
    const halo = live("Label halo")!;
    expect(landmarks).toBeTruthy();
    expect(halo).toBeTruthy();
    expect(store.getState().overviewLandmarks).toBe(false);
    expect(store.getState().labelHalo).toBe(true);

    const r1 = await agent.act({
      steps: [{ ref: landmarks.ref, action: "toggle" }],
    });
    expect(r1.ok).toBe(true);
    expect(store.getState().overviewLandmarks).toBe(true);

    const r2 = await agent.act({
      steps: [{ ref: halo.ref, action: "toggle" }],
    });
    expect(r2.ok).toBe(true);
    expect(store.getState().labelHalo).toBe(false);
  });

  it("exposes Auto/Classic/Map layout mode and swaps Classic-only controls for Map", async () => {
    const store = createGraphLeafStore();
    const onResetLayout = vi.fn();
    render(
      <GraphLeafContext.Provider value={store}>
        <GraphControls
          onAnimate={vi.fn()}
          onResetLayout={onResetLayout}
        />
      </GraphLeafContext.Provider>,
    );

    expect(store.getState().layoutMode).toBe("auto");
    const layoutMode = live("Layout mode");
    expect(layoutMode).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Map" }));
    expect(store.getState().layoutMode).toBe("map");

    expect(live("Reset layout")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Forces" })).toBeNull();
    expect(screen.getByText("Lens")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Folders" })).toBeTruthy();
    expect(screen.getByText("Visible notes: 0")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Tags" }));
    expect(store.getState().mapLens).toBe("tags");
    fireEvent.click(screen.getByRole("radio", { name: "Communities" }));
    expect(store.getState().mapLens).toBe("communities");

    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(onResetLayout).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("radio", { name: "Classic" }));
    expect(store.getState().layoutMode).toBe("classic");
    expect(screen.getByRole("button", { name: "Forces" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset layout" })).toBeNull();
  });
});
