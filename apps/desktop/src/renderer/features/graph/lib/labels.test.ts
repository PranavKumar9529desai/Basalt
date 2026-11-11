import { describe, expect, it, vi, type Mock } from "vitest";
import { drawOverlayLabels } from "./labels";

/** Canvas stub whose drawing calls stay typed as mocks, so assertions can read
 *  `.mock.calls` without casting at every use. */
type MockContext = CanvasRenderingContext2D & {
  clearRect: Mock;
  fillText: Mock;
  strokeText: Mock;
  measureText: Mock;
};

function makeContext(): MockContext {
  return {
    clearRect: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 6 })),
    font: "",
    fillStyle: "",
    globalAlpha: 1,
  } as unknown as MockContext;
}

const base = {
  canvasW: 200,
  canvasH: 120,
  positions: new Float32Array([20, 20, 21, 20]),
  count: 2,
  map: [0, 1],
  hoverIndex: -1,
  project: (x: number, y: number) => [x, y] as [number, number],
  isTag: [false, false],
  paths: ["first-note.md", "second-note.md"],
  labelColor: "#fff",
  scale: 2,
};

describe("drawOverlayLabels", () => {
  it("suppresses overlapping labels in a dense graph", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, base);

    expect(ctx.fillText).toHaveBeenCalledTimes(1);
  });

  it("draws the focused label and suppresses a colliding zoom label", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      // Neighbour sits close enough that its label box hits the focused one.
      positions: new Float32Array([100, 100, 104, 100]),
      hoverIndex: 0,
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn).toContain("first-note.md");
    // The zoom labels flow around the focused label.
    expect(drawn).not.toContain("second-note.md");
  });

  it("names the hovered node exactly once, even when it is in the zoom pass", () => {
    const ctx = makeContext();
    drawOverlayLabels(ctx, base);

    const ctxHover = makeContext();
    drawOverlayLabels(ctxHover, { ...base, hoverIndex: 0 });

    const drawn = ctxHover.fillText.mock.calls.map((call) => call[0]);
    expect(drawn.filter((text) => text === "first-note.md")).toHaveLength(1);
  });

  it("collapses duplicate map entries for the same node", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      positions: new Float32Array([20, 20, 220, 20]),
      map: [0, 0],
      paths: ["same-note.md", "same-note.md"],
      isTag: [false, false],
      count: 2,
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn.filter((text) => text === "same-note.md")).toHaveLength(1);
  });

  it("never strokes labels — no halo, matching Obsidian", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, hoverIndex: 0 });

    expect(ctx.strokeText).not.toHaveBeenCalled();
  });

  it("shows only the focused label below the label zoom octave", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, scale: 0.4 });
    expect(ctx.fillText).not.toHaveBeenCalled();

    drawOverlayLabels(ctx, { ...base, scale: 0.4, hoverIndex: 1 });
    expect(ctx.fillText.mock.calls.map((call) => call[0])).toEqual(["second-note.md"]);
  });

  it("labels tag nodes with their # prefix and notes without it", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      positions: new Float32Array([20, 20, 160, 100]),
      isTag: [true, false],
      paths: ["dsa", "note"],
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn).toContain("#dsa");
    expect(drawn).toContain("note");
  });
});
