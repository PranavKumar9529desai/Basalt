import { describe, expect, it } from "vitest";
import { createCanvasBezier } from "./bezier";

type Side = "top" | "right" | "bottom" | "left";

function edgeAnchor(id: string, x: number, y: number, side: Side) {
  return { id, point: { x, y }, side };
}

describe("createCanvasBezier", () => {
  it("uses perpendicular control points clamped to 70–150px", () => {
    expect(
      createCanvasBezier(
        edgeAnchor("source", 0, 0, "right"),
        edgeAnchor("target", 20, 0, "left"),
      ).path,
    ).toBe("M0,0 C70,0 -50,0 20,0");
    expect(
      createCanvasBezier(
        edgeAnchor("source", 0, 0, "right"),
        edgeAnchor("target", 1000, 0, "left"),
      ).path,
    ).toBe("M0,0 C150,0 850,0 1000,0");
    expect(
      createCanvasBezier(
        edgeAnchor("source", 0, 0, "bottom"),
        edgeAnchor("target", 0, 1000, "top"),
      ).path,
    ).toBe("M0,0 C0,150 0,850 0,1000");
  });

  it("places edge labels at the cubic curve midpoint", () => {
    expect(
      createCanvasBezier(
        edgeAnchor("source", 0, 0, "right"),
        edgeAnchor("target", 100, 100, "left"),
      ),
    ).toEqual({
      path: "M0,0 C70.71067811865476,0 29.289321881345245,100 100,100",
      labelX: 50,
      labelY: 50,
    });
  });

  it("routes around a node intersecting the direct edge", () => {
    const routed = createCanvasBezier(
      edgeAnchor("source", 0, 0, "right"),
      edgeAnchor("target", 400, 0, "left"),
      [
        { id: "source", x: -100, y: -70, width: 100, height: 140 },
        { id: "obstacle", x: 170, y: -40, width: 60, height: 80 },
        { id: "target", x: 400, y: -70, width: 100, height: 140 },
      ],
    );

    expect(routed.path).toBe(
      "M0,0 C150,0 150,0 150,0 L150,-52 Q150,-60 158,-60 L242,-60 Q250,-60 250,-52 L250,0 C250,0 250,0 400,0",
    );
  });
});
