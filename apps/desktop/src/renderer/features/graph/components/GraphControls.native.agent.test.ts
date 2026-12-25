// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGraphLeafState } from "../store/graphLeafState";
import { mountGraphControls } from "./graphControlsPanel";

let approved = true;
const agent = createAgent({ allow: () => approved });

function live(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

const mountedCleanups: Array<() => void> = [];

function mount(
  initial?: Parameters<typeof createGraphLeafState>[0],
  onAnimate = vi.fn(),
) {
  const state = createGraphLeafState(initial);
  const controls = mountGraphControls({ state, onAnimate });
  document.body.appendChild(controls.element);
  mountedCleanups.push(() => {
    controls.destroy();
  });
  return { state, controls, onAnimate };
}

afterEach(() => {
  approved = true;
  while (mountedCleanups.length > 0) {
    mountedCleanups.pop()?.();
  }
  document.body.replaceChildren();
});

describe("GraphControls native agent parity", () => {
  it("labels search and group controls per index and gates Remove behind confirm", async () => {
    const { state, controls } = mount({
      colorGroups: [{ id: "g1", query: "tag:work", color: "#112233" }],
    });
    await Promise.resolve();

    expect(live("Search files")).toBeTruthy();

    const groupsBtn = controls.element.querySelector(
      'button[aria-label="Groups"]',
    ) as HTMLButtonElement;
    expect(groupsBtn).toBeTruthy();
    groupsBtn.click();
    await Promise.resolve();

    const labels = agent
      .snapshot()
      .filter((item) => !item.offPage)
      .map((item) => item.label);
    expect(labels).toContain("Filter for color group 1");
    expect(labels).toContain("Remove color group 1");
    expect(
      controls.element.querySelector('input[aria-label="Color for group 1"]'),
    ).toBeTruthy();

    const remove = live("Remove color group 1")!;
    expect(remove.confirm).toBe('Deletes the color group for "tag:work"');

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: remove.ref, action: "press" }],
    });
    expect(refused.ok).toBe(false);
    expect(state.getState().colorGroups).toHaveLength(1);

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: remove.ref, action: "press" }],
    });
    expect(confirmed.ok).toBe(true);
    expect(state.getState().colorGroups).toHaveLength(0);
  });

  it("exposes Overview landmarks and Label halo toggles in Display", async () => {
    const { state } = mount();
    await Promise.resolve();

    const landmarks = live("Overview landmarks")!;
    const halo = live("Label halo")!;
    expect(landmarks).toBeTruthy();
    expect(halo).toBeTruthy();
    expect(state.getState().overviewLandmarks).toBe(false);
    expect(state.getState().labelHalo).toBe(true);

    const r1 = await agent.act({
      steps: [{ ref: landmarks.ref, action: "setPressed", args: [true] }],
    });
    expect(r1.ok).toBe(true);
    expect(state.getState().overviewLandmarks).toBe(true);

    const r2 = await agent.act({
      steps: [{ ref: halo.ref, action: "setPressed", args: [false] }],
    });
    expect(r2.ok).toBe(true);
    expect(state.getState().labelHalo).toBe(false);
  });

  it("exposes Layout mode segmented control in Forces and updates state", async () => {
    const { state, controls } = mount();
    await Promise.resolve();

    expect(state.getState().layoutMode).toBe("auto");
    const forcesBtn = controls.element.querySelector(
      'button[aria-label="Forces"]',
    ) as HTMLButtonElement;
    forcesBtn.click();
    await Promise.resolve();

    const layoutMode = live("Layout mode");
    expect(layoutMode).toBeTruthy();

    const actResult = await agent.act({
      steps: [{ ref: layoutMode!.ref, action: "setValue", args: ["clustered"] }],
    });
    expect(actResult.ok).toBe(true);
    expect(state.getState().layoutMode).toBe("clustered");

    const classicRadio = controls.element.querySelector(
      '[role="radio"][data-value="classic"], [role="radio"]',
    ) as HTMLElement | null;
    expect(classicRadio).toBeTruthy();
    state.setLayoutMode("classic");
    expect(state.getState().layoutMode).toBe("classic");
  });

  it("updates sliders, local filter visibility, and animate trigger", async () => {
    const { state, controls, onAnimate } = mount({ local: true, localDepth: 2 });
    await Promise.resolve();

    const depthSlider = controls.element.querySelector(
      'input[type="range"][aria-label="Depth"]',
    ) as HTMLInputElement;
    expect(depthSlider).toBeTruthy();
    expect(depthSlider.value).toBe("2");
    depthSlider.value = "4";
    depthSlider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(state.getState().localDepth).toBe(4);

    const animateBtn = Array.from(
      controls.element.querySelectorAll("button"),
    ).find((b) => b.textContent === "Animate")!;
    expect(animateBtn.hidden).toBe(true);

    state.setLocal(false);
    expect(animateBtn.hidden).toBe(false);
    animateBtn.click();
    expect(onAnimate).toHaveBeenCalledTimes(1);
  });

  it("preserves focus on color group filter input while typing", () => {
    const { state, controls } = mount({
      colorGroups: [{ id: "g1", query: "tag:a", color: "#112233" }],
    });
    const groupsBtn = controls.element.querySelector(
      'button[aria-label="Groups"]',
    ) as HTMLButtonElement;
    groupsBtn.click();

    const filterInput = controls.element.querySelector(
      'input[aria-label="Filter for color group 1"]',
    ) as HTMLInputElement;
    filterInput.focus();
    filterInput.value = "tag:ab";
    filterInput.dispatchEvent(new Event("input", { bubbles: true }));

    expect(state.getState().colorGroups[0]?.query).toBe("tag:ab");
    expect(document.activeElement).toBe(filterInput);
  });
});
