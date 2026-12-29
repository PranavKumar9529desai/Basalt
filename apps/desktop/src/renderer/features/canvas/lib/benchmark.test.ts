import { describe, expect, it } from "vitest";
import {
  CANVAS_DEFAULT_TIER_SIZES,
  canvasBenchSpec,
  canvasTierSizes,
  cardPosition,
  coldOpenRepsForSize,
  dragResetCard,
  makeCanvasDoc,
} from "./benchmark";
import type { CanvasCommandHandle } from "./commands";
import { CanvasSceneStore } from "../engine/sceneStore";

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

  it("builds deterministic JSON Canvas documents on a 50-card grid", () => {
    const doc = makeCanvasDoc(10);
    expect(doc.nodes).toHaveLength(10);
    expect(doc.edges).toHaveLength(5);
    expect(doc.nodes?.[0]).toMatchObject({
      id: "n0",
      type: "text",
      x: 0,
      y: 0,
      width: 250,
      height: 140,
    });
    expect(doc.nodes?.[1]).toMatchObject(cardPosition(1));
    expect(doc.edges?.[0]).toMatchObject({
      id: "e0",
      fromNode: "n0",
      toNode: "n1",
      fromSide: "right",
      toSide: "left",
    });
  });
});

describe("canvas bench teardown", () => {
  it("empties the mounted scene so card editors can be released", async () => {
    const store = new CanvasSceneStore();
    store.load(makeCanvasDoc(2));
    expect(store.nodes.size).toBe(2);
    expect(store.edges.size).toBe(1);

    const handle = {
      scene: store,
      resetScene: (doc: Parameters<NonNullable<CanvasCommandHandle["resetScene"]>>[0]) => {
        store.load(doc);
      },
    } as unknown as CanvasCommandHandle;

    await canvasBenchSpec.unmount(handle);

    expect(store.nodes.size).toBe(0);
    expect(store.edges.size).toBe(0);
  });
});

describe("drag reset", () => {
  it("restores the fixture slot", () => {
    const store = new CanvasSceneStore();
    store.load(makeCanvasDoc(2));
    store.updateNode("n0", { x: 280, y: 200 });
    const handle = { scene: store } as CanvasCommandHandle;

    dragResetCard(handle, "n0");

    expect(store.getNode("n0")).toMatchObject(cardPosition(0));
  });
});
