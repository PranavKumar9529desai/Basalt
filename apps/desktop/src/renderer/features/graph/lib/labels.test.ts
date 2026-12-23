import { describe, expect, it, vi, type Mock } from "vitest";
import {
  Canvas2dLabelPainter,
  drawOverlayLabels,
  labelText,
  wrapLabel,
} from "./labels";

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
    strokeStyle: "",
    lineJoin: "round",
    lineWidth: 0,
    globalAlpha: 1,
  } as unknown as MockContext;
}

const base = {
  canvasW: 400,
  canvasH: 240,
  positions: new Float32Array([20, 20, 200, 20]),
  count: 2,
  map: [0, 1],
  hoverIndex: -1,
  neighbors: null as number[] | null,
  motions: new Map(),
  project: (x: number, y: number) => [x, y] as [number, number],
  isTag: [false, false],
  paths: ["first-note.md", "second-note.md"],
  labelColor: "#fff",
  scale: 2,
};

describe("labelText", () => {
  it("strips .md from notes and keeps other extensions", () => {
    expect(labelText("folder/Meeting.md", false)).toBe("Meeting");
    expect(labelText("attachments/image.png", false)).toBe("image.png");
    expect(labelText("board.canvas", false)).toBe("board.canvas");
  });

  it("prefixes tags with #", () => {
    expect(labelText("dsa/binary-search", true)).toBe("#dsa/binary-search");
  });
});

describe("wrapLabel", () => {
  const measure = (text: string) => text.length * 10;

  it("keeps a short label on one line", () => {
    expect(wrapLabel(measure, "Short", 300)).toEqual(["Short"]);
  });

  it("wraps at the width boundary and splits unbreakable tokens", () => {
    expect(wrapLabel(measure, "one two three four", 80)).toEqual([
      "one two",
      "three",
      "four",
    ]);
    expect(wrapLabel(measure, "abcdefghij", 50)).toEqual([
      "abcde",
      "fghij",
    ]);
  });
});

describe("drawOverlayLabels", () => {
  it("culls overlapping labels and prioritizes higher landmarkScores", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      positions: new Float32Array([100, 100, 101, 100]),
      paths: ["low-degree.md", "hub-note.md"],
      landmarkScores: new Float32Array([0.1, 0.95]),
      motions: new Map(),
    });

    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    expect(ctx.fillText.mock.calls[0][0]).toBe("hub-note");
  });

  it("draws non-overlapping labels", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, base);

    expect(ctx.fillText).toHaveBeenCalledTimes(2);
  });

  it("names the hovered node exactly once, even with duplicate map entries", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      positions: new Float32Array([20, 20, 220, 20]),
      map: [0, 0],
      paths: ["same-note.md", "same-note.md"],
      isTag: [false, false],
      hoverIndex: 0,
      neighbors: [0],
      motions: new Map(),
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn.filter((text) => text === "same-note")).toHaveLength(1);
  });

  it("strokes halo only when labelHalo is enabled", () => {
    const ctxOn = makeContext();
    drawOverlayLabels(ctxOn, {
      ...base,
      labelHalo: true,
      haloColor: "#101514",
      motions: new Map(),
    });
    expect(ctxOn.strokeText).toHaveBeenCalledTimes(2);

    const ctxOff = makeContext();
    drawOverlayLabels(ctxOff, {
      ...base,
      labelHalo: false,
      haloColor: "#101514",
      motions: new Map(),
    });
    expect(ctxOff.strokeText).not.toHaveBeenCalled();
  });

  it("shows overview landmarks at zoomed-out scale only when enabled", () => {
    const opts = {
      ...base,
      scale: 0.08,
      landmarkScores: new Float32Array([0.9, 0.0]),
      motions: new Map(),
    };

    const ctxOff = makeContext();
    drawOverlayLabels(ctxOff, { ...opts, overviewLandmarks: false });
    expect(ctxOff.fillText).not.toHaveBeenCalled();

    const ctxOn = makeContext();
    drawOverlayLabels(ctxOn, { ...opts, overviewLandmarks: true, motions: new Map() });
    expect(ctxOn.fillText.mock.calls.map((call) => call[0])).toEqual(["first-note"]);
  });

  it("fades labels in below the octave and still shows the focused one", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, scale: 0.4, motions: new Map() });
    expect(ctx.fillText).not.toHaveBeenCalled();

    drawOverlayLabels(ctx, {
      ...base,
      scale: 0.4,
      hoverIndex: 1,
      neighbors: [],
      motions: new Map(),
    });
    expect(ctx.fillText.mock.calls.map((call) => call[0])).toEqual(["second-note"]);
  });

  it("eases unrelated labels to 0.2 and keeps neighbours at full alpha", () => {
    const ctx = makeContext();
    const motions = new Map<number, { fade: number; move: number }>();
    const opts = {
      ...base,
      canvasW: 600,
      positions: new Float32Array([40, 40, 180, 40, 340, 40]),
      count: 3,
      map: [0, 1, 2],
      paths: ["a.md", "b.md", "c.md"],
      isTag: [false, false, false],
      hoverIndex: 0,
      neighbors: [1],
      motions,
      scale: 2,
    };

    for (let frame = 0; frame < 80; frame++) drawOverlayLabels(ctx, opts);
    for (let frame = 0; frame < 80; frame++) drawOverlayLabels(ctx, opts);

    expect(motions.get(0)!.fade).toBeCloseTo(1, 2);
    expect(motions.get(1)!.fade).toBeCloseTo(1, 2);
    expect(motions.get(2)!.fade).toBeCloseTo(0.2, 2);
    expect(motions.get(0)!.move).toBeCloseTo(15, 1);
    expect(motions.get(2)!.move).toBeCloseTo(0, 1);
  });

  it("wraps a long note name into multiple lines", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, {
      ...base,
      count: 1,
      map: [0],
      paths: ["a very long note name that cannot fit on one single line.md"],
      isTag: [false],
      positions: new Float32Array([180, 20]),
      scale: 1,
      motions: new Map(),
    });

    expect(ctx.fillText.mock.calls.length).toBeGreaterThan(1);
    expect(ctx.fillText.mock.calls.map((call) => call[0]).join(" ")).toBe(
      "a very long note name that cannot fit on one single line",
    );
  });

  it("bounds labels drawn per frame, focused label first", () => {
    const ctx = makeContext();
    const n = 500;
    const positions = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      positions[i * 2] = (i % 10) * 120;
      positions[i * 2 + 1] = Math.floor(i / 10) * 40;
    }
    const map = Array.from({ length: n }, (_, i) => i);
    const paths = Array.from({ length: n }, (_, i) => `note-${i}.md`);
    const isTag = Array.from({ length: n }, () => false);

    drawOverlayLabels(ctx, {
      ...base,
      canvasW: 1600,
      canvasH: 2000,
      positions,
      count: n,
      map,
      paths,
      isTag,
      hoverIndex: n - 1,
      neighbors: [0, 1, 2],
      maxLabelsPerFrame: 20,
      motions: new Map(),
    });

    expect(ctx.fillText.mock.calls.length).toBeLessThanOrEqual(20);
    expect(ctx.fillText.mock.calls[0][0]).toBe(`note-${n - 1}`);
  });

  it("uses pre-sorted landmarkOrder to prioritize highest-landmark nodes", () => {
    const ctx = makeContext();
    const painter = new Canvas2dLabelPainter(ctx);

    painter.paint({
      ...base,
      positions: new Float32Array([100, 100, 101, 100]),
      paths: ["low-degree.md", "hub-note.md"],
      landmarkScores: new Float32Array([0.1, 0.95]),
      landmarkOrder: new Uint32Array([1, 0]),
      motions: new Map(),
    });

    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    expect(ctx.fillText.mock.calls[0][0]).toBe("hub-note");
  });

  it("skips clearRect when returning early on consecutive empty frames", () => {
    const ctx = makeContext();
    const painter = new Canvas2dLabelPainter(ctx);

    // Initially empty: no clearRect needed when zoomed out with no labels.
    painter.paint({
      ...base,
      scale: 0.1,
      overviewLandmarks: false,
      motions: new Map(),
    });
    expect(ctx.clearRect).not.toHaveBeenCalled();

    // Draw a visible frame: clears once.
    painter.paint({
      ...base,
      scale: 2,
      motions: new Map(),
    });
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);

    // Transition back to empty: clears once to erase previous labels.
    painter.paint({
      ...base,
      scale: 0.1,
      overviewLandmarks: false,
      motions: new Map(),
    });
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);

    // Consecutive empty frame: skips clearRect.
    painter.paint({
      ...base,
      scale: 0.1,
      overviewLandmarks: false,
      motions: new Map(),
    });
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
  });
});
