import { describe, expect, it } from "vitest";
import {
  buildCanvasPreviewMap,
  CANVAS_EDGE_ANCHOR_OFFSET,
} from "./preview-map";
import type { CanvasDocument } from "../types";

const BOX = { width: 400, height: 300 };

function textNode(id: string, x: number, y: number, w: number, h: number) {
  return { id, type: "text" as const, x, y, width: w, height: h, text: id };
}

describe("buildCanvasPreviewMap", () => {
  it("returns null for an empty document", () => {
    expect(buildCanvasPreviewMap(null, BOX)).toBeNull();
    expect(buildCanvasPreviewMap({ nodes: [] }, BOX)).toBeNull();
  });

  it("fits the document bounds into the target box", () => {
    const map = buildCanvasPreviewMap(
      { nodes: [textNode("a", 0, 0, 200, 100)] },
      BOX,
    );
    expect(map).not.toBeNull();
    // pad = max(w,h) * 0.02 = 4
    expect(map!.viewBox).toEqual({ x: -4, y: -4, width: 208, height: 108 });
    // width binds: 400 / 208 = 1.923…
    expect(map!.scale).toBeCloseTo(400 / 208, 5);
    expect(map!.cards).toBe(1);
    expect(map!.focusRect).toBeNull();
  });

  it("derives edge anchors from card borders, offset by half a handle", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 300, 0, 100, 50)],
      edges: [{ id: "e", fromNode: "a", toNode: "b" }],
    };
    const map = buildCanvasPreviewMap(doc, BOX)!;
    expect(CANVAS_EDGE_ANCHOR_OFFSET).toBe(7);
    expect(map.paths).toHaveLength(1);
    const { d } = map.paths[0]!;
    // right anchor: x + width + 7 = 107, y = height / 2 = 25
    expect(d.startsWith("M107,25 C")).toBe(true);
    // left anchor: x - 7 = 293, same y
    expect(d.endsWith("293,25")).toBe(true);
    expect(map.connections).toBe(1);
    expect(map.markers).toHaveLength(1);
    // parity with the leaf: an uncoloured edge uses the accent token, not the border
    expect(map.paths[0]!.stroke).toContain("--sat-accent-primary");
  });

  it("emits groups before cards so containers paint behind", () => {
    const doc: CanvasDocument = {
      nodes: [
        textNode("card", 20, 20, 100, 50),
        {
          id: "group",
          type: "group",
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          label: "Group",
        },
      ],
    };
    expect(buildCanvasPreviewMap(doc, BOX)!.rects.map((r) => r.key)).toEqual([
      "group",
      "card",
    ]);
  });

  it("drops labels that cannot be read at the fitted scale", () => {
    const wide: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 4000, 0, 100, 50)],
    };
    expect(buildCanvasPreviewMap(wide, BOX)!.labels).toEqual([]);

    const small: CanvasDocument = {
      nodes: [textNode("Signup", 0, 0, 200, 100)],
    };
    expect(buildCanvasPreviewMap(small, BOX)!.labels.map((l) => l.text)).toEqual(
      ["Signup"],
    );
  });

  it("keeps the focused card's label so the ring maps to the inspector", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 4000, 0, 100, 50)],
    };
    const map = buildCanvasPreviewMap(doc, { ...BOX, focusId: "b" })!;
    expect(map.labels.map((l) => l.key)).toEqual(["b"]);
    expect(map.focusRect).not.toBeNull();
    // 2 screen px expressed in document units
    expect(map.focusRect!.strokeWidth).toBeCloseTo(2 / map.scale, 2);
  });

  it("draws 1px borders at every scale by dividing by the fitted scale", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 4000, 0, 100, 50)],
    };
    const map = buildCanvasPreviewMap(doc, BOX)!;
    for (const rect of map.rects) {
      expect(rect.strokeWidth * map.scale).toBeCloseTo(1, 1);
    }
  });

  it("is deterministic", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 300, 0, 100, 50)],
      edges: [{ id: "e", fromNode: "a", toNode: "b", color: "2" }],
    };
    expect(JSON.stringify(buildCanvasPreviewMap(doc, BOX))).toBe(
      JSON.stringify(buildCanvasPreviewMap(doc, BOX)),
    );
  });
});
