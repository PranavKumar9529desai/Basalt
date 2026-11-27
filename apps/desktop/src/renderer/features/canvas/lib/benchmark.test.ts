import { describe, expect, it } from "vitest";
import { applyNodeChanges, type Edge } from "@xyflow/react";
import {
  CANVAS_DEFAULT_TIER_SIZES,
  canvasBenchSpec,
  canvasTierSizes,
  coldOpenRepsForSize,
  dragResetChange,
} from "./benchmark";
import type { CanvasXYNode } from "./mapper";
import type { CanvasScene } from "./scene";

function makeScene() {
  let nodes: CanvasXYNode[] = [
    {
      id: "n0",
      type: "canvasText",
      position: { x: 80, y: 40 },
      data: { text: "Card 0" },
    },
  ];
  let edges: Edge[] = [{ id: "e0", source: "n0", target: "n1" }];
  return {
    get nodes() {
      return nodes;
    },
    get edges() {
      return edges;
    },
    resetNodes(nextNodes: CanvasXYNode[], nextEdges: Edge[] = []) {
      nodes = nextNodes;
      edges = nextEdges;
    },
    onNodesChange(changes: Parameters<CanvasScene["onNodesChange"]>[0]) {
      nodes = applyNodeChanges(changes, nodes) as CanvasXYNode[];
    },
  };
}

describe("canvas bench tiers", () => {
  it("runs the four default scale tiers", () => {
    expect(canvasTierSizes(false)).toEqual(CANVAS_DEFAULT_TIER_SIZES);
    expect(canvasBenchSpec.tiers.map((t) => t.id)).toEqual([
      "50-cards",
      "200-cards",
      "500-cards",
      "1000-cards",
    ]);
  });

  it("adds the 2000-card stress tier only when opted in", () => {
    expect(canvasTierSizes(true)).toEqual([...CANVAS_DEFAULT_TIER_SIZES, 2000]);
  });

  it("caps measured cold opens on heavy tiers", () => {
    expect(coldOpenRepsForSize(50)).toBeUndefined();
    expect(coldOpenRepsForSize(200)).toBeUndefined();
    expect(coldOpenRepsForSize(500)).toBe(3);
    expect(coldOpenRepsForSize(1000)).toBe(3);
    expect(coldOpenRepsForSize(2000)).toBe(3);
  });

  it("applies the cap to the mount phase as each tier builds", async () => {
    const mount = canvasBenchSpec.phases[0]!;
    const tier = (id: string) => canvasBenchSpec.tiers.find((t) => t.id === id)!;

    await tier("500-cards").build();
    expect(mount.reps).toBe(3);
    expect(mount.warmup).toBe(1);

    await tier("200-cards").build();
    expect(mount.reps).toBeUndefined();
    expect(mount.warmup).toBeUndefined();
  });
});

describe("canvas bench teardown", () => {
  it("empties the mounted scene so card editors can be released", async () => {
    const scene = makeScene() as unknown as CanvasScene;
    expect(scene.nodes).toHaveLength(1);
    expect(scene.edges).toHaveLength(1);

    await canvasBenchSpec.unmount(scene);

    expect(scene.nodes).toEqual([]);
    expect(scene.edges).toEqual([]);
  });
});

describe("drag reset", () => {
  it("restores the fixture slot and clears the dragging flag", () => {
    const scene = makeScene() as unknown as CanvasScene;
    scene.nodes[0]!.position = { x: 200, y: 160 };
    scene.onNodesChange([
      { type: "position", id: "n0", position: { x: 280, y: 200 }, dragging: true },
    ]);
    expect(scene.nodes[0]!.dragging).toBe(true);

    scene.onNodesChange([dragResetChange(scene.nodes[0]!.id)]);

    expect(scene.nodes[0]!.position).toEqual({ x: 0, y: 0 });
    expect(scene.nodes[0]!.dragging).toBe(false);
  });
});
