import { describe, expect, it, vi } from "vitest";
import { drawOverlayLabels } from "./labels";

function makeContext() {
  return {
    clearRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 6 })),
    font: "",
    fillStyle: "",
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
}

const base = {
  canvasW: 200,
  canvasH: 120,
  positions: new Float32Array([20, 20, 21, 20]),
  count: 2,
  map: [0, 1],
  hoverIndex: -1,
  neighbors: null,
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

  it("keeps the hovered neighborhood labeled even when the graph is large", () => {
    const ctx = makeContext();
    const positions = new Float32Array(1600 * 2);
    const map = Array.from({ length: 1600 }, (_, i) => i);
    const paths = map.map((i) => `note-${i}.md`);
    positions[2] = 40;
    positions[3] = 40;

    drawOverlayLabels(ctx, {
      ...base,
      positions,
      count: 1600,
      map,
      paths,
      hoverIndex: 0,
      neighbors: [1],
    });

    // Focused label plus one neighbor: the focused label is drawn even when
    // the graph is dense (Obsidian pins it to screen size when zoomed out).
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).toHaveBeenCalledWith(
      "note-1.md",
      40,
      expect.closeTo(40 + (8 + 5) * Math.sqrt(2), 1),
    );
  });
});
