import { describe, expect, it, vi, type Mock } from "vitest";
import {
  drawOverlayLabels,
  LABEL_MAX_DRAW_PER_FRAME,
  LABEL_MAX_WRAP_PER_FRAME,
  labelText,
  wrapLabel,
} from "./labels";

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
  it("draws every visible label — Obsidian does not cull overlaps", () => {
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
    });

    const drawn = ctx.fillText.mock.calls.map((call) => call[0]);
    expect(drawn.filter((text) => text === "same-note")).toHaveLength(1);
  });

  it("never strokes labels — no halo, matching Obsidian", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, hoverIndex: 0, neighbors: [1] });

    expect(ctx.strokeText).not.toHaveBeenCalled();
  });

  it("fades labels in below the octave and still shows the focused one", () => {
    const ctx = makeContext();

    drawOverlayLabels(ctx, { ...base, scale: 0.4 });
    expect(ctx.fillText).not.toHaveBeenCalled();

    drawOverlayLabels(ctx, { ...base, scale: 0.4, hoverIndex: 1, neighbors: [] });
    expect(ctx.fillText.mock.calls.map((call) => call[0])).toEqual(["second-note"]);
  });

  it("eases unrelated labels to 0.2 and keeps neighbours at full alpha", () => {
    const ctx = makeContext();
    const motions = new Map<number, { fade: number; move: number }>();
    const opts = {
      ...base,
      positions: new Float32Array([20, 20, 80, 20, 150, 20]),
      count: 3,
      map: [0, 1, 2],
      paths: ["a.md", "b.md", "c.md"],
      isTag: [false, false, false],
      hoverIndex: 0,
      neighbors: [1],
      motions,
      scale: 2,
    };

    // Warm the fade toward 1 for every label.
    for (let frame = 0; frame < 80; frame++) drawOverlayLabels(ctx, opts);
    // Now hover node 0: unrelated node 2 eases to 0.2, node 1 stays 1.
    for (let frame = 0; frame < 80; frame++) drawOverlayLabels(ctx, opts);

    expect(motions.get(0)!.fade).toBeCloseTo(1, 2);
    expect(motions.get(1)!.fade).toBeCloseTo(1, 2);
    expect(motions.get(2)!.fade).toBeCloseTo(0.2, 2);
    // The focused label is moved down by the eased 15 px.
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
      positions: new Float32Array([20, 20]),
      scale: 1,
    });

    expect(ctx.fillText.mock.calls.length).toBeGreaterThan(1);
    expect(ctx.fillText.mock.calls.map((call) => call[0]).join(" ")).toBe(
      "a very long note name that cannot fit on one single line",
    );
  });

  it("bounds labels drawn per frame, focused label first", () => {
    const ctx = makeContext();
    const n = 5000;
    const positions = new Float32Array(n * 2);
    const map = Array.from({ length: n }, (_, i) => i);
    const paths = Array.from({ length: n }, (_, i) => `note-${i}.md`);
    const isTag = Array.from({ length: n }, () => false);

    drawOverlayLabels(ctx, {
      ...base,
      positions,
      count: n,
      map,
      paths,
      isTag,
      hoverIndex: 4999,
      neighbors: [0, 1, 2],
      maxLabelsPerFrame: 100,
    });

    expect(ctx.fillText.mock.calls.length).toBeLessThanOrEqual(100);
    // The focused label is prioritized ahead of grid order.
    expect(ctx.fillText.mock.calls[0][0]).toBe("note-4999");
  });

  it("bounds fresh wrap measurements per frame", () => {
    const ctx = makeContext();
    const n = 1000;
    const positions = new Float32Array(n * 2).map(() => 20);
    const map = Array.from({ length: n }, (_, i) => i);
    // Short names: wrapLabel measures exactly once per label when it fits,
    // so measureText calls count the wraps actually performed this frame.
    const paths = Array.from({ length: n }, (_, i) => `n${i}.md`);
    const isTag = Array.from({ length: n }, () => false);

    drawOverlayLabels(ctx, {
      ...base,
      positions,
      count: n,
      map,
      paths,
      isTag,
    });

    expect(ctx.fillText.mock.calls.length).toBe(n);
    expect(ctx.measureText.mock.calls.length).toBe(LABEL_MAX_WRAP_PER_FRAME);
    expect(LABEL_MAX_DRAW_PER_FRAME).toBeGreaterThan(0);
  });
});
