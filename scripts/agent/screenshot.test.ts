import { describe, expect, it } from "vitest";
import type { Cdp } from "./cdp";
import { captureSurface, clampClip, SCREENSHOT_SURFACES } from "./screenshot";

describe("agent screenshot helpers", () => {
  it("exposes expected named surfaces", () => {
    expect(SCREENSHOT_SURFACES).toContain("window");
    expect(SCREENSHOT_SURFACES).toContain("quick-switcher");
    expect(SCREENSHOT_SURFACES).toContain("command-palette");
    expect(SCREENSHOT_SURFACES).toContain("editor");
  });

  it("clamps expanded clip rectangles inside viewport bounds", () => {
    const clip = clampClip(
      { x: 4, y: 6, width: 800, height: 600 },
      { width: 800, height: 600 },
      12,
    );
    expect(clip).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it("expands clip by margin when inside viewport", () => {
    const clip = clampClip(
      { x: 100, y: 120, width: 300, height: 200 },
      { width: 1280, height: 800 },
      10,
    );
    expect(clip).toEqual({ x: 90, y: 110, width: 320, height: 220 });
  });

  it("rejects unknown surface names before touching CDP", async () => {
    const fakeCdp = {} as Cdp;
    await expect(
      captureSurface(fakeCdp, "nonexistent-surface", "/tmp/unused.png"),
    ).rejects.toThrow(/unknown surface "nonexistent-surface"/);
  });
});
