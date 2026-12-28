// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { uiAct } from "../bridge";
import {
  assertWindowVisible,
  awaitWithFrameWatchdog,
  nextFrameSafe,
  occludedWindowError,
  waitForConditionSafe,
} from "./visibility";

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: hidden,
  });
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: hidden ? "hidden" : "visible",
  });
}

afterEach(() => {
  setHidden(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("visibility-safe frame waits", () => {
  it("fails fast with an occluded-window error when the document is hidden", async () => {
    setHidden(true);
    expect(() => assertWindowVisible("unit")).toThrow(
      /window is hidden or occluded/,
    );
    const framed = nextFrameSafe("unit", 50);
    const condition = waitForConditionSafe(() => false, "unit", 50);
    await expect(framed).rejects.toThrow(/window is hidden or occluded/);
    await expect(condition).rejects.toThrow(/window is hidden or occluded/);
  });

  it("rejects a frame wait when animation frames never arrive", async () => {
    const raf = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 1 as never);
    try {
      await expect(nextFrameSafe("stalled", 20)).rejects.toThrow(
        /window is hidden or occluded.*no frame within 20ms/,
      );
    } finally {
      raf.mockRestore();
    }
  });

  it("resolves a frame wait once a frame arrives", async () => {
    await expect(nextFrameSafe("visible", 500)).resolves.toBeUndefined();
  });

  it("watchdog rejects a pending task when frames stop, with explicit detail", async () => {
    const raf = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 1 as never);
    try {
      const never = new Promise<string>(() => {});
      await expect(
        awaitWithFrameWatchdog(never, "ui_act", 20),
      ).rejects.toThrow(/ui_act: window is hidden or occluded.*no animation frame/);
    } finally {
      raf.mockRestore();
    }
  });

  it("watchdog resolves a task that completes before the stall budget", async () => {
    await expect(
      awaitWithFrameWatchdog(Promise.resolve("done"), "ui_act", 500),
    ).resolves.toBe("done");
  });

  it("occludedWindowError carries the operation and detail", () => {
    const error = occludedWindowError("probe", "no frames");
    expect(error.message).toContain("probe: window is hidden or occluded");
    expect(error.message).toContain("no frames");
  });
});

describe("ui_act visibility preflight", () => {
  it("rejects before touching the bridge while hidden", async () => {
    setHidden(true);
    await expect(
      uiAct({ steps: [{ ref: "c1", action: "press" }] }),
    ).rejects.toThrow(/ui_act: window is hidden or occluded/);
  });
});
