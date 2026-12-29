// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ZOOM_STEP } from "../engine/camera";
import { mountCanvasChromeHost, type CanvasChromeActions } from "./chromeHost";

const cleanups: Array<() => void> = [];

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
});

function mountHost() {
  const calls: string[] = [];
  const actions: CanvasChromeActions = {
    onAddTextCard: () => calls.push("add-text"),
    onAddNote: () => calls.push("add-note"),
    onAddMedia: () => calls.push("add-media"),
    onZoomBy: (delta) => calls.push(`zoom:${delta}`),
    onResetZoom: () => calls.push("reset-zoom"),
    onZoomToFit: () => calls.push("zoom-fit"),
    onUndo: () => calls.push("undo"),
    onRedo: () => calls.push("redo"),
    onToggleReadOnly: () => calls.push("toggle-readonly"),
    onDelete: () => calls.push("delete"),
    onColorChange: (color) => calls.push(`color:${color ?? "none"}`),
    onZoomToSelection: () => calls.push("zoom-selection"),
  };
  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);
  const host = mountCanvasChromeHost(wrapper, actions);
  cleanups.push(() => {
    host.destroy();
    wrapper.remove();
  });
  return { host, calls };
}

function findEntry(
  agent: ReturnType<typeof createAgent>,
  label: string,
  component?: string,
) {
  return agent
    .snapshot()
    .find(
      (entry) =>
        entry.label === label &&
        (component === undefined || entry.component === component),
    );
}

async function press(agent: ReturnType<typeof createAgent>, label: string) {
  const entry = findEntry(agent, label, "button");
  expect(entry).toBeDefined();
  const result = await agent.act({
    steps: [{ ref: entry!.ref, action: "press" }],
  });
  expect(result.ok).toBe(true);
}

describe("Canvas chrome agent parity", () => {
  it("exposes card dock, quick settings, zoom, and history controls", async () => {
    const { host, calls } = mountHost();
    host.sync({ canUndo: true, canRedo: true, zoom: 0 });
    await Promise.resolve();
    const agent = createAgent({ allow: () => true });
    const labels = agent
      .snapshot()
      .map((entry) => entry.label)
      .filter(Boolean);
    for (const label of [
      "Add text card",
      "Quick settings",
      "Zoom in",
      "Reset zoom",
      "Zoom to fit",
      "Zoom out",
      "Undo",
      "Redo",
    ]) {
      expect(labels).toContain(label);
    }

    await press(agent, "Add text card");
    await press(agent, "Zoom in");
    await press(agent, "Reset zoom");
    await press(agent, "Zoom to fit");
    await press(agent, "Zoom out");
    await press(agent, "Undo");
    await press(agent, "Redo");

    const quick = findEntry(agent, "Quick settings", "menu");
    expect(quick).toBeDefined();
    const opened = await agent.act({
      steps: [{ ref: quick!.ref, action: "setOpen", args: [true] }],
    });
    expect(opened.ok).toBe(true);
    await Promise.resolve();
    const openQuick = findEntry(agent, "Quick settings", "menu");
    expect(openQuick?.open).toBe(true);
    expect(openQuick?.buttons).toEqual(
      expect.arrayContaining(["Snap to grid", "Snap to objects", "Read-only"]),
    );
    expect(calls).toEqual([
      "add-text",
      `zoom:${ZOOM_STEP}`,
      "reset-zoom",
      "zoom-fit",
      `zoom:${-ZOOM_STEP}`,
      "undo",
      "redo",
    ]);
  });

  it("exposes the Color submenu when a card is selected", async () => {
    const { host, calls } = mountHost();
    host.sync({
      zoom: 0,
      selection: {
        anchor: { x: 400, y: 300 },
        nodes: [{ id: "node-1", type: "text", editable: true }],
        edges: [],
      },
    });
    await Promise.resolve();
    const agent = createAgent({ allow: () => true });
    await press(agent, "Color");
    await Promise.resolve();
    const labels = agent
      .snapshot()
      .map((entry) => entry.label)
      .filter(Boolean);
    expect(labels).toContain("Color");
    expect(labels).toContain("Clear color");
    expect(labels).toContain("Purple color");

    await press(agent, "Purple color");
    await press(agent, "Clear color");
    expect(calls).toEqual(["color:6", "color:none"]);
  });
});
