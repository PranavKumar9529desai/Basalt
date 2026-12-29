import { describe, expect, it } from "vitest";
import {
  computeDragSnap,
  computeResizeSnap,
  computeSelectionAlignment,
  snapDistanceForScale,
  type BBox,
} from "./snapping";

function bbox(minX: number, minY: number, width: number, height: number): BBox {
  return { minX, minY, maxX: minX + width, maxY: minY + height };
}

function dragSnap(
  movingBBox: BBox,
  candidates: readonly BBox[],
  overrides: Partial<Parameters<typeof computeDragSnap>[0]> = {},
) {
  return computeDragSnap({
    movingBBox,
    candidates,
    scale: 1,
    gridSpacing: 20,
    snapToObjects: true,
    snapToGrid: false,
    ...overrides,
  });
}

function resizeSnap(
  value: number,
  axis: "x" | "y",
  candidates: readonly BBox[],
  overrides: Partial<Parameters<typeof computeResizeSnap>[0]> = {},
) {
  return computeResizeSnap({
    value,
    axis,
    candidates,
    scale: 1,
    gridSpacing: 20,
    snapToObjects: true,
    snapToGrid: false,
    ...overrides,
  });
}

describe("snapDistanceForScale", () => {
  it("scales 15 world px by zoom and rounds up", () => {
    expect(snapDistanceForScale(1)).toBe(15);
    expect(snapDistanceForScale(2)).toBe(8);
    expect(snapDistanceForScale(0.5)).toBe(30);
    expect(snapDistanceForScale(0.1)).toBe(150);
    expect(snapDistanceForScale(0.0625)).toBe(240);
  });
});

describe("computeDragSnap", () => {
  it("snaps a moving left edge onto a candidate left edge with a guideline", () => {
    const result = dragSnap(bbox(104, 300, 80, 60), [bbox(100, 200, 40, 60)]);
    expect(result.dx).toBe(-4);
    expect(result.dy).toBe(0);
    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(false);
    expect(result.guidelines).toHaveLength(2);
    expect(result.guidelines[0]).toEqual({
      axis: "x",
      from: { x: 100, y: 200 },
      to: { x: 100, y: 360 },
      points: [
        { x: 100, y: 200 },
        { x: 100, y: 260 },
        { x: 100, y: 300 },
        { x: 100, y: 360 },
      ],
    });
    expect(result.guidelines[1]).toMatchObject({
      axis: "x",
      from: { x: 140, y: 200 },
      to: { x: 140, y: 330 },
    });
  });

  it("emits all three vertical lines (left, center, right) for same-width cards", () => {
    const result = dragSnap(bbox(204, 300, 250, 60), [bbox(200, 60, 250, 60)]);
    expect(result.dx).toBe(-4);
    expect(result.guidelines.map((line) => line.from.x)).toEqual([
      200,
      325,
      450,
    ]);
  });

  it("snaps center-to-center and corner-to-edge alignments", () => {
    const centered = dragSnap(bbox(148.5, 500, 100, 50), [
      bbox(100, 200, 200, 200),
    ]);
    expect(centered.dx).toBe(1.5);
    expect(centered.snappedX).toBe(true);
    expect(centered.guidelines[0]).toMatchObject({
      axis: "x",
      from: { x: 200, y: 300 },
      to: { x: 200, y: 525 },
    });

    const cornerToEdge = dragSnap(bbox(98, 500, 40, 40), [
      bbox(100, 0, 80, 60),
    ]);
    expect(cornerToEdge.dx).toBe(2);
    expect(cornerToEdge.snappedX).toBe(true);
  });

  it("snaps on the Y axis and builds a horizontal guideline", () => {
    const result = dragSnap(bbox(500, 98, 80, 40), [bbox(0, 100, 100, 40)]);
    expect(result.dy).toBe(2);
    expect(result.dx).toBe(0);
    expect(result.guidelines).toHaveLength(3);
    expect(result.guidelines[0]).toEqual({
      axis: "y",
      from: { x: 0, y: 100 },
      to: { x: 580, y: 100 },
      points: [
        { x: 0, y: 100 },
        { x: 100, y: 100 },
        { x: 500, y: 100 },
        { x: 580, y: 100 },
      ],
    });
  });

  it("snaps on both axes and returns x then y guidelines", () => {
    const result = dragSnap(bbox(102, 98, 50, 40), [bbox(100, 100, 100, 100)]);
    expect(result.dx).toBe(-2);
    expect(result.dy).toBe(2);
    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);
    expect(result.guidelines.map((line) => line.axis)).toEqual([
      "x",
      "x",
      "y",
    ]);
  });

  it("scales the object snap distance with zoom", () => {
    const candidate = bbox(0, 1000, 1000, 40);
    const atScaleOne = dragSnap(bbox(16, 2000, 10, 40), [candidate]);
    expect(atScaleOne.dx).toBe(0);
    expect(atScaleOne.snappedX).toBe(false);
    expect(atScaleOne.guidelines).toEqual([]);

    const atScaleTwo = dragSnap(bbox(8, 2000, 10, 40), [candidate], {
      scale: 2,
    });
    expect(atScaleTwo.dx).toBe(-8);
    expect(atScaleTwo.snappedX).toBe(true);

    const atHalfScale = dragSnap(bbox(29, 2000, 10, 40), [candidate], {
      scale: 0.5,
    });
    expect(atHalfScale.dx).toBe(-29);
    expect(atHalfScale.snappedX).toBe(true);
  });

  it("chooses the closest candidate across multiple bboxes", () => {
    const result = dragSnap(bbox(200, 3000, 60, 40), [
      bbox(0, 1000, 190, 40),
      bbox(202, 2000, 190, 40),
    ]);
    expect(result.dx).toBe(2);
    expect(result.snappedX).toBe(true);
  });

  it("ignores objects when snapToObjects is false", () => {
    const result = dragSnap(bbox(104, 300, 80, 60), [bbox(100, 200, 40, 60)], {
      snapToObjects: false,
    });
    expect(result).toEqual({
      dx: 0,
      dy: 0,
      snappedX: false,
      snappedY: false,
      guidelines: [],
    });
  });

  it("falls back to grid only for axes unmatched by object snap", () => {
    const result = dragSnap(bbox(102, 53, 50, 40), [bbox(100, 300, 100, 40)], {
      snapToGrid: true,
    });
    expect(result.dx).toBe(-2);
    expect(result.dy).toBe(7);
    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);
    expect(result.guidelines).toHaveLength(2);
    expect(result.guidelines[0]).toMatchObject({
      axis: "x",
      from: { x: 100, y: 60 },
      to: { x: 100, y: 340 },
    });
    expect(result.guidelines[1]).toMatchObject({
      axis: "x",
      from: { x: 150, y: 60 },
      to: { x: 150, y: 320 },
    });
  });

  it("snaps minX and minY to the grid when no objects match", () => {
    const result = dragSnap(bbox(27, -12, 20, 20), [], {
      snapToGrid: true,
    });
    expect(result.dx).toBe(-7);
    expect(result.dy).toBe(-8);
    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);
    expect(result.guidelines).toEqual([]);
  });

  it("keeps an object snap even when it is not on the grid", () => {
    const result = dragSnap(bbox(104, 300, 80, 60), [bbox(100, 200, 40, 60)], {
      gridSpacing: 50,
      snapToGrid: true,
    });
    expect(result.dx).toBe(-4);
    expect(result.snappedX).toBe(true);
  });
});

describe("computeResizeSnap", () => {
  const candidate = bbox(100, 50, 100, 100);

  it("snaps a resized X edge to candidate edges and center", () => {
    expect(resizeSnap(96, "x", [candidate])).toEqual({
      value: 100,
      snapped: true,
      guideline: {
        axis: "x",
        from: { x: 100, y: 50 },
        to: { x: 100, y: 150 },
        points: [
          { x: 100, y: 50 },
          { x: 100, y: 150 },
        ],
      },
    });

    const center = resizeSnap(147, "x", [candidate]);
    expect(center.value).toBe(150);
    expect(center.guideline).toEqual({
      axis: "x",
      from: { x: 150, y: 50 },
      to: { x: 150, y: 150 },
      points: [{ x: 150, y: 100 }],
    });
  });

  it("snaps a resized Y edge to candidate edges and center", () => {
    expect(resizeSnap(143, "y", [candidate])).toEqual({
      value: 150,
      snapped: true,
      guideline: {
        axis: "y",
        from: { x: 100, y: 150 },
        to: { x: 200, y: 150 },
        points: [
          { x: 100, y: 150 },
          { x: 200, y: 150 },
        ],
      },
    });
  });

  it("respects the zoom-scaled snap distance", () => {
    expect(resizeSnap(116, "x", [candidate])).toEqual({
      value: 116,
      snapped: false,
      guideline: null,
    });

    const hitAtScaleTwo = resizeSnap(108, "x", [candidate], { scale: 2 });
    expect(hitAtScaleTwo.value).toBe(100);
    expect(hitAtScaleTwo.snapped).toBe(true);

    expect(resizeSnap(109, "x", [candidate], { scale: 2 })).toEqual({
      value: 109,
      snapped: false,
      guideline: null,
    });
  });

  it("falls back to grid without a guideline when objects miss", () => {
    expect(resizeSnap(27, "x", [candidate], { snapToGrid: true })).toEqual({
      value: 20,
      snapped: true,
      guideline: null,
    });
    expect(
      resizeSnap(-12, "y", [], {
        snapToObjects: false,
        snapToGrid: true,
      }),
    ).toEqual({ value: -20, snapped: true, guideline: null });
  });

  it("lets an object snap win over grid and returns unchanged when disabled", () => {
    const objectWins = resizeSnap(96, "x", [candidate], {
      gridSpacing: 200,
      snapToGrid: true,
    });
    expect(objectWins.value).toBe(100);
    expect(objectWins.snapped).toBe(true);
    expect(objectWins.guideline?.axis).toBe("x");

    expect(resizeSnap(96, "x", [candidate], { snapToObjects: false })).toEqual({
      value: 96,
      snapped: false,
      guideline: null,
    });
  });
});

describe("computeSelectionAlignment", () => {
  const nodes = [
    { id: "a", x: 10, y: 20, width: 40, height: 20 },
    { id: "b", x: 100, y: 80, width: 60, height: 30 },
    { id: "c", x: 50, y: 40, width: 20, height: 10 },
  ];

  it("aligns horizontally and vertically against the selection bounds", () => {
    const bounds = { minX: 10, minY: 20, maxX: 160, maxY: 110 };
    expect(
      computeSelectionAlignment(nodes, "left", 20).map((n) => n.x),
    ).toEqual([10, 10, 10]);
    expect(
      computeSelectionAlignment(nodes, "right", 20).map((n) => n.x + n.width),
    ).toEqual([160, 160, 160]);
    expect(
      computeSelectionAlignment(nodes, "center", 20).map(
        (n) => n.x + n.width / 2,
      ),
    ).toEqual([85, 85, 85]);
    expect(computeSelectionAlignment(nodes, "top", 20).map((n) => n.y)).toEqual(
      [20, 20, 20],
    );
    expect(
      computeSelectionAlignment(nodes, "bottom", 20).map((n) => n.y + n.height),
    ).toEqual([110, 110, 110]);
    expect(
      computeSelectionAlignment(nodes, "middle", 20).map(
        (n) => n.y + n.height / 2,
      ),
    ).toEqual([65, 65, 65]);
    expect(
      computeSelectionAlignment(nodes, "right", 20, bounds).map(
        (n) => n.x + n.width,
      ),
    ).toEqual([160, 160, 160]);
    expect(nodes.map((node) => node.y)).toEqual([20, 80, 40]);
  });

  it("distributes evenly between fixed ends on each axis", () => {
    expect(computeSelectionAlignment(nodes, "distribute-h", 20)).toEqual([
      { id: "a", x: 10, y: 20, width: 40, height: 20 },
      { id: "b", x: 100, y: 80, width: 60, height: 30 },
      { id: "c", x: 65, y: 40, width: 20, height: 10 },
    ]);
    expect(computeSelectionAlignment(nodes, "distribute-v", 20)).toEqual([
      { id: "a", x: 10, y: 20, width: 40, height: 20 },
      { id: "b", x: 100, y: 80, width: 60, height: 30 },
      { id: "c", x: 50, y: 55, width: 20, height: 10 },
    ]);
  });

  it("justifies nodes to fill the selection bounds on each axis", () => {
    expect(computeSelectionAlignment(nodes, "justify-h", 20)).toEqual([
      { id: "a", x: 10, y: 20, width: 150, height: 20 },
      { id: "b", x: 10, y: 80, width: 150, height: 30 },
      { id: "c", x: 10, y: 40, width: 150, height: 10 },
    ]);
    expect(computeSelectionAlignment(nodes, "justify-v", 20)).toEqual([
      { id: "a", x: 10, y: 20, width: 40, height: 90 },
      { id: "b", x: 100, y: 20, width: 60, height: 90 },
      { id: "c", x: 50, y: 20, width: 20, height: 90 },
    ]);
  });

  it("leaves a single node unchanged for distribute, justify, and arrange", () => {
    const single = [{ id: "only", x: 5, y: 6, width: 30, height: 40 }];
    for (const mode of [
      "distribute-h",
      "distribute-v",
      "justify-h",
      "justify-v",
      "arrange-h",
      "arrange-v",
      "arrange-grid",
    ] as const) {
      const result = computeSelectionAlignment(single, mode, 20);
      expect(result).toEqual(single);
      expect(result).not.toBe(single);
    }
    expect(computeSelectionAlignment([], "left", 20)).toEqual([]);
  });

  it("arranges overlapping nodes into rows then lays them out", () => {
    const input = [
      { id: "a", x: 50, y: 0, width: 20, height: 20 },
      { id: "b", x: 0, y: 5, width: 10, height: 10 },
      { id: "c", x: 10, y: 40, width: 30, height: 10 },
    ];
    expect(computeSelectionAlignment(input, "arrange-h", 10)).toEqual([
      { id: "a", x: 20, y: 5, width: 20, height: 20 },
      { id: "b", x: 0, y: 5, width: 10, height: 10 },
      { id: "c", x: 50, y: 5, width: 30, height: 10 },
    ]);
    expect(computeSelectionAlignment(input, "arrange-v", 10)).toEqual([
      { id: "a", x: 0, y: 25, width: 20, height: 20 },
      { id: "b", x: 0, y: 5, width: 10, height: 10 },
      { id: "c", x: 0, y: 55, width: 30, height: 10 },
    ]);
    expect(computeSelectionAlignment(input, "arrange-grid", 10)).toEqual([
      { id: "a", x: 20, y: 0, width: 20, height: 20 },
      { id: "b", x: 0, y: 0, width: 10, height: 10 },
      { id: "c", x: 0, y: 30, width: 30, height: 10 },
    ]);
    expect(
      computeSelectionAlignment(input, "arrange-grid", 10, {
        minX: 100,
        minY: 200,
        maxX: 300,
        maxY: 400,
      }),
    ).toEqual([
      { id: "a", x: 120, y: 200, width: 20, height: 20 },
      { id: "b", x: 100, y: 200, width: 10, height: 10 },
      { id: "c", x: 100, y: 230, width: 30, height: 10 },
    ]);
  });
});
