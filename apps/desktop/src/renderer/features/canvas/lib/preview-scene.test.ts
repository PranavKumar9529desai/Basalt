import { describe, expect, it } from "vitest";
import {
  buildCanvasPreviewScene,
  CANVAS_EDGE_ANCHOR_OFFSET,
  classifyCanvasTextLines,
  LARGE_CANVAS_NODE_THRESHOLD,
} from "./preview-scene";
import { selectCanvasNoteTargets } from "./preview-note-cache";
import type { CanvasDocument } from "../types";

const BOX = { width: 400, height: 300 };

function textNode(id: string, x: number, y: number, w: number, h: number, text = id) {
  return { id, type: "text" as const, x, y, width: w, height: h, text };
}

describe("classifyCanvasTextLines", () => {
  it("classifies headings, tasks, bullets, quotes, and strips inline markdown", () => {
    const lines = classifyCanvasTextLines(
      [
        "## **Architecture**",
        "- [x] Ship [[Spec|the spec]]",
        "- [ ] Wire `preview`",
        "- Bullet with [link](https://example.com)",
        "> Quote line",
        "Plain paragraph",
      ].join("\n"),
    );
    expect(lines).toEqual([
      { kind: "heading", level: 2, text: "Architecture" },
      { kind: "task", checked: true, text: "Ship the spec" },
      { kind: "task", checked: false, text: "Wire preview" },
      { kind: "bullet", text: "Bullet with link" },
      { kind: "quote", text: "Quote line" },
      { kind: "text", text: "Plain paragraph" },
    ]);
  });

  it("strips YAML frontmatter before classifying text lines", () => {
    const lines = classifyCanvasTextLines(
      "---\ntags: [a, b]\n---\n## Real Heading\nBody text",
    );
    expect(lines).toEqual([
      { kind: "heading", level: 2, text: "Real Heading" },
      { kind: "text", text: "Body text" },
    ]);
  });
});

describe("buildCanvasPreviewScene", () => {
  it("returns null for an empty document", () => {
    expect(buildCanvasPreviewScene(null, BOX)).toBeNull();
    expect(buildCanvasPreviewScene({ nodes: [] }, BOX)).toBeNull();
  });

  it("fits the document bounds into the target box", () => {
    const scene = buildCanvasPreviewScene(
      { nodes: [textNode("a", 0, 0, 200, 100)] },
      BOX,
    );
    expect(scene).not.toBeNull();
    // pad = max(16, max(200, 100) * 0.03) = 16
    expect(scene!.bounds).toEqual({ minX: -16, minY: -16, width: 232, height: 132 });
    expect(scene!.scale).toBeCloseTo(400 / 232, 5);
    expect(scene!.cardsCount).toBe(1);
    expect(scene!.simplified).toBe(false);
  });

  it("derives edge anchors, fromEnd/toEnd markers, and edge labels", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 300, 0, 100, 50)],
      edges: [
        {
          id: "e",
          fromNode: "a",
          toNode: "b",
          fromEnd: "arrow",
          toEnd: "arrow",
          label: "depends on",
        },
        {
          id: "e2",
          fromNode: "a",
          toNode: "b",
          toEnd: "none",
        },
      ],
    };
    const scene = buildCanvasPreviewScene(doc, BOX)!;
    expect(CANVAS_EDGE_ANCHOR_OFFSET).toBe(7);
    expect(scene.edges).toHaveLength(2);
    const e1 = scene.edges.find((edge) => edge.id === "e")!;
    expect(e1.d.startsWith("M107,25 C")).toBe(true);
    expect(e1.d.endsWith("293,25")).toBe(true);
    expect(e1.fromMarkerId).not.toBeNull();
    expect(e1.toMarkerId).not.toBeNull();
    expect(e1.label).toBe("depends on");

    const e2 = scene.edges.find((edge) => edge.id === "e2")!;
    expect(e2.fromMarkerId).toBeNull();
    expect(e2.toMarkerId).toBeNull();
  });

  it("separates groups from cards and projects file and link metadata", () => {
    const doc: CanvasDocument = {
      nodes: [
        {
          id: "group",
          type: "group",
          x: 0,
          y: 0,
          width: 500,
          height: 300,
          label: "Cluster",
        },
        {
          id: "img",
          type: "file",
          x: 20,
          y: 20,
          width: 180,
          height: 120,
          file: "assets/diagram.png",
          subpath: "#hero",
        },
        {
          id: "lnk",
          type: "link",
          x: 240,
          y: 20,
          width: 180,
          height: 100,
          url: "https://www.basalt.dev/docs/canvas",
        },
      ],
    };
    const scene = buildCanvasPreviewScene(doc, { ...BOX, focusId: "lnk" })!;
    expect(scene.groups).toHaveLength(1);
    expect(scene.groups[0]!.label).toBe("Cluster");
    expect(scene.cards).toHaveLength(2);

    const fileCard = scene.cards.find((c) => c.id === "img");
    expect(fileCard).toMatchObject({
      kind: "file",
      stem: "diagram",
      ext: "png",
      subpath: "#hero",
      mediaKind: "image",
      focused: false,
    });

    const linkCard = scene.cards.find((c) => c.id === "lnk");
    expect(linkCard).toMatchObject({
      kind: "link",
      domain: "basalt.dev",
      path: "/docs/canvas",
      focused: true,
    });
  });

  it("enables simplified mode above LARGE_CANVAS_NODE_THRESHOLD", () => {
    const nodes = Array.from(
      { length: LARGE_CANVAS_NODE_THRESHOLD + 1 },
      (_, index) =>
        textNode(
          `n${index}`,
          (index % 10) * 260,
          Math.floor(index / 10) * 160,
          200,
          100,
          `Line 1 ${index}\nLine 2 ${index}`,
        ),
    );
    const scene = buildCanvasPreviewScene({ nodes }, BOX)!;
    expect(scene.simplified).toBe(true);
    const first = scene.cards[0]!;
    expect(first.kind === "text" && first.lines).toHaveLength(1);
  });

  it("expands bounds to enclose outward-bowing edge loops", () => {
    const doc: CanvasDocument = {
      nodes: [textNode("a", 0, 0, 100, 50), textNode("b", 0, 120, 100, 50)],
      edges: [
        { id: "left-loop", fromNode: "a", toNode: "b", fromSide: "left", toSide: "left" },
        { id: "right-loop", fromNode: "a", toNode: "b", fromSide: "right", toSide: "right" },
      ],
    };
    const scene = buildCanvasPreviewScene(doc, BOX)!;
    expect(scene.bounds.minX).toBeLessThan(-50);
    expect(scene.bounds.minX + scene.bounds.width).toBeGreaterThan(150);
  });

  it("selects legible markdown file nodes by area up to the variant cap", () => {
    const doc: CanvasDocument = {
      nodes: [
        { id: "small", type: "file", x: 0, y: 0, width: 100, height: 80, file: "small.md" },
        { id: "big", type: "file", x: 120, y: 0, width: 320, height: 240, file: "big.md" },
        { id: "img", type: "file", x: 460, y: 0, width: 300, height: 240, file: "pic.png" },
      ],
    };
    const scene = buildCanvasPreviewScene(doc, BOX)!;
    const targets = selectCanvasNoteTargets(scene, "compact", (f) => `vault/${f}`);
    expect(targets.map((t) => t.file)).toEqual(["big.md", "small.md"]);
  });
});
