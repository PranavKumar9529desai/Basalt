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
    strokeStyle: "",
    lineWidth: 0,
    lineJoin: "round",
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

  it("draws the focused label and suppresses a colliding neighbour", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      // Neighbour sits close enough that its label box hits the focused one.
      positions: new Float32Array([100, 100, 104, 100]),
      hoverIndex: 0,
      neighbors: [1],
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn).toContain("first-note.md");
    // Exempting the whole hover set (not just the focused label) is what turned
    // hovering a tag hub into a wall of overlapping filenames.
    expect(drawn).not.toContain("second-note.md");
  });

  it("caps the hover set so a hub cannot label hundreds of neighbours", () => {
    const ctx = makeContext();
    const count = 200;
    const positions = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      positions[i * 2] = 40 + i * 60;
      positions[i * 2 + 1] = 40;
    }
    const map = Array.from({ length: count }, (_, i) => i);

    drawOverlayLabels(ctx, {
      ...base,
      canvasW: 4000,
      canvasH: 400,
      positions,
      count,
      map,
      paths: map.map((i) => `note-${i}.md`),
      isTag: map.map(() => false),
      sizes: Float32Array.from({ length: count }, () => 8),
      hoverIndex: 0,
      neighbors: map.slice(1),
    });

    expect(ctx.fillText.mock.calls.length).toBeLessThanOrEqual(25);
  });

  it("haloes each label in the canvas colour so text survives a link field", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, haloColor: "#fbfaff" });

    expect(ctx.strokeText).toHaveBeenCalled();
    expect(ctx.strokeStyle).toBe("#fbfaff");
  });
});
