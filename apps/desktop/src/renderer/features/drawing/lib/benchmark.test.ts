import { describe, expect, it, vi } from "vitest";
import {
  drawingBenchSpec,
  makeDrawingScene,
  makeDrawingTiers,
} from "./benchmark";

describe("drawing benchmark tiers", () => {
  it("defaults to 50, 200 and 500 elements", async () => {
    const fixtures = await Promise.all(
      makeDrawingTiers(false).map((tier) => tier.build()),
    );
    expect(fixtures.map((fixture) => fixture.size)).toEqual([50, 200, 500]);
    expect(fixtures.map((fixture) => fixture.name)).toEqual([
      "bench-drawing-50.excalidraw.md",
      "bench-drawing-200.excalidraw.md",
      "bench-drawing-500.excalidraw.md",
    ]);
  });

  it("adds opt-in stress scales beyond the default tiers", async () => {
    const fixtures = await Promise.all(
      makeDrawingTiers(true).map((tier) => tier.build()),
    );
    expect(fixtures.map((fixture) => fixture.size)).toEqual([
      50, 200, 500, 1000, 2000,
    ]);
  });

  it("caps cold-open measured reps at three", () => {
    const mount = drawingBenchSpec.phases.find((phase) => !("run" in phase));
    expect(mount?.reps).toBe(3);
  });

  it("wraps fixtures in the canonical # Excalidraw Data / ## Drawing shell", () => {
    const md = makeDrawingScene(5);
    expect(md).toContain("excalidraw-plugin: parsed");
    expect(md).toContain("# Excalidraw Data");
    expect(md).not.toMatch(/^# Drawing$/m);
    expect(md).toContain("## Drawing\n```json\n");
    const match = /```json\n([\s\S]*?)\n```/.exec(md);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]) as { elements: unknown[] };
    expect(parsed.elements).toHaveLength(5);
  });
});

describe("drawing benchmark unmount", () => {
  it("resets the live Excalidraw scene before the tab closes", async () => {
    const resetScene = vi.fn();
    const leaf = {
      api: { resetScene },
      size: 50,
    } as unknown as Parameters<typeof drawingBenchSpec.unmount>[0];

    await drawingBenchSpec.unmount(leaf);

    expect(resetScene).toHaveBeenCalledOnce();
  });
});
