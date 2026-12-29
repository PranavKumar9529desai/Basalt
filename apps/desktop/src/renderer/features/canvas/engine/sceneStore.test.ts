import { describe, expect, it } from "vitest";
import type { CanvasDocument, CanvasEdge, CanvasNode } from "../types";
import {
  bboxContains,
  bboxIntersects,
  computeEdgeBezier,
  edgeBBox,
  expandBBox,
  inferSide,
  nodeBBox,
  offsetPoint,
  sideMidpoint,
  unionBBox,
} from "./geometry";
import { CanvasSceneStore } from "./sceneStore";

function textNode(id: string, x = 0, y = 0, width = 100, height = 100): CanvasNode {
  return { id, type: "text", text: id, x, y, width, height };
}

function groupNode(id: string, x: number, y: number, width: number, height: number): CanvasNode {
  return { id, type: "group", label: id, x, y, width, height };
}

function edge(id: string, fromNode: string, toNode: string, patch: Partial<CanvasEdge> = {}): CanvasEdge {
  return { id, fromNode, toNode, ...patch };
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

describe("canvas geometry", () => {
  it("computes boxes, side midpoints, offsets, and union/expand helpers", () => {
    const box = nodeBBox({ x: 10, y: 20, width: 100, height: 60 });
    expect(box).toEqual({ minX: 10, minY: 20, maxX: 110, maxY: 80 });
    expect(sideMidpoint(box, "top")).toEqual({ x: 60, y: 20 });
    expect(sideMidpoint(box, "right")).toEqual({ x: 110, y: 50 });
    expect(sideMidpoint(box, "bottom")).toEqual({ x: 60, y: 80 });
    expect(sideMidpoint(box, "left")).toEqual({ x: 10, y: 50 });
    expect(offsetPoint({ x: 60, y: 50 }, "top", 7)).toEqual({ x: 60, y: 43 });
    expect(offsetPoint({ x: 60, y: 50 }, "right", 7)).toEqual({ x: 67, y: 50 });
    expect(offsetPoint({ x: 60, y: 50 }, "bottom", 7)).toEqual({ x: 60, y: 57 });
    expect(offsetPoint({ x: 60, y: 50 }, "left", 7)).toEqual({ x: 53, y: 50 });
    expect(expandBBox(box, 5)).toEqual({ minX: 5, minY: 15, maxX: 115, maxY: 85 });
    expect(unionBBox([])).toBeNull();
    expect(unionBBox([box, { minX: 200, minY: 0, maxX: 250, maxY: 40 }])).toEqual({
      minX: 10, minY: 0, maxX: 250, maxY: 80,
    });
    const other = { minX: 100, minY: 70, maxX: 200, maxY: 150 };
    expect(bboxIntersects(box, other)).toBe(true);
    expect(bboxIntersects(box, { minX: 111, minY: 0, maxX: 120, maxY: 10 })).toBe(false);
    expect(bboxContains(box, { minX: 20, minY: 20, maxX: 100, maxY: 80 })).toBe(true);
    expect(bboxContains(box, other)).toBe(false);
  });

  it("infers sides from center angle, matching Obsidian", () => {
    const from = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(inferSide(from, { minX: 300, minY: 0, maxX: 400, maxY: 100 })).toBe("right");
    expect(inferSide(from, { minX: 0, minY: 300, maxX: 100, maxY: 400 })).toBe("bottom");
    expect(inferSide(from, { minX: -400, minY: 0, maxX: -300, maxY: 100 })).toBe("left");
    expect(inferSide(from, { minX: 0, minY: -400, maxX: 100, maxY: -300 })).toBe("top");
    expect(inferSide(from, { minX: 150, minY: 50, maxX: 250, maxY: 150 })).toBe("right");
    expect(inferSide(from, { minX: 10, minY: 120, maxX: 110, maxY: 220 })).toBe("bottom");
  });

  it("computes offset cubic beziers with clamped control distance and center", () => {
    const bezier = computeEdgeBezier(
      { x: 100, y: 50 }, "right", { x: 300, y: 50 }, "left", "arrow", "arrow",
    );
    expect(bezier.fromAnchor).toEqual({ x: 100, y: 50 });
    expect(bezier.toAnchor).toEqual({ x: 300, y: 50 });
    expect(bezier.from).toEqual({ x: 107, y: 50 });
    expect(bezier.to).toEqual({ x: 293, y: 50 });
    expect(bezier.cp1).toEqual({ x: 200, y: 50 });
    expect(bezier.cp2).toEqual({ x: 200, y: 50 });
    expect(bezier.center).toEqual({ x: 200, y: 50 });
    expect(bezier.path).toBe("M107,50 C200,50 200,50 293,50");

    const withNone = computeEdgeBezier(
      { x: 100, y: 50 }, "right", { x: 300, y: 50 }, "left", "none", "none",
    );
    expect(withNone.path).toBe(
      "M100 50 L107 50 M107,50 C200,50 200,50 293,50 M293 50 L300 50",
    );

    const close = computeEdgeBezier(
      { x: 10, y: 5 }, "right", { x: 20, y: 5 }, "left", "none", "none",
    );
    expect(close.cp1).toEqual({ x: 87, y: 5 });
    expect(close.cp2).toEqual({ x: -57, y: 5 });
    expect(close.center).toEqual({ x: 15, y: 5 });
  });

  it("computes an edge bbox covering anchors and the cubic curve", () => {
    const fromBox = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    const toBox = { minX: 300, minY: 0, maxX: 400, maxY: 100 };
    expect(edgeBBox(fromBox, "right", toBox, "left")).toEqual({
      minX: 100, minY: 50, maxX: 300, maxY: 50,
    });
    const vertical = edgeBBox(fromBox, "bottom", toBox, "top");
    expect(vertical.minX).toBeLessThanOrEqual(50);
    expect(vertical.maxX).toBeGreaterThanOrEqual(350);
    expect(vertical.minY).toBeLessThanOrEqual(-7);
    expect(vertical.maxY).toBeGreaterThanOrEqual(107);
  });
});

describe("CanvasSceneStore load and serialize", () => {
  it("ignores unknown node types, drops dangling edges, infers sides, and omits defaults", () => {
    const doc = {
      nodes: [
        textNode("a", 0, 0),
        textNode("b", 300, 0),
        groupNode("g", -50, -50, 500, 300),
        { id: "u", type: "unknown", x: 0, y: 0, width: 10, height: 10 },
      ],
      edges: [
        edge("e-ab", "a", "b"),
        edge("e-arrow", "a", "b", {
          fromSide: "top", toSide: "bottom", fromEnd: "arrow", toEnd: "none",
          color: "1", label: "hello",
        }),
        edge("e-defaults", "b", "a", {
          fromSide: "right", toSide: "left", fromEnd: "none", toEnd: "arrow",
        }),
        edge("e-dangling", "a", "missing"),
      ],
    } as unknown as CanvasDocument;

    const store = new CanvasSceneStore();
    store.load(doc);
    expect(store.nodes.size).toBe(3);
    expect(store.getNode("u")).toBeUndefined();
    expect(store.edges.size).toBe(3);
    expect(store.getEdge("e-dangling")).toBeUndefined();
    expect(store.getEdge("e-ab")).toMatchObject({
      fromSide: "right", toSide: "left", fromEnd: "none", toEnd: "arrow",
    });
    expect(store.getEdge("e-arrow")).toMatchObject({
      fromEnd: "arrow", toEnd: "none", color: "1", label: "hello",
    });

    const serialized = store.serialize();
    expect(serialized.nodes?.map((node) => node.id)).toEqual(["a", "b", "g"]);
    expect(serialized.edges?.map((item) => item.id)).toEqual(["e-ab", "e-arrow", "e-defaults"]);
    const outAb = serialized.edges!.find((item) => item.id === "e-ab")!;
    expect("fromEnd" in outAb).toBe(false);
    expect("toEnd" in outAb).toBe(false);
    expect(outAb).toMatchObject({ fromSide: "right", toSide: "left" });
    const outDefaults = serialized.edges!.find((item) => item.id === "e-defaults")!;
    expect("fromEnd" in outDefaults).toBe(false);
    expect("toEnd" in outDefaults).toBe(false);
    const outArrow = serialized.edges!.find((item) => item.id === "e-arrow")!;
    expect(outArrow).toMatchObject({
      fromEnd: "arrow", toEnd: "none", color: "1", label: "hello",
    });

    serialized.nodes![0]!.x = 999;
    expect(store.getNode("a")!.x).toBe(0);
    expect(ids(store.getEdgesForNode("a")).sort()).toEqual(["e-ab", "e-arrow", "e-defaults"]);
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
  });

  it("resets scene, indexes, and history on reload", () => {
    const store = new CanvasSceneStore();
    store.load({ nodes: [textNode("a")], edges: [] });
    store.addNode(textNode("b", 300, 0));
    expect(store.canUndo).toBe(true);
    expect(store.queryNodes({ minX: 0, minY: 0, maxX: 150, maxY: 150 })).toHaveLength(1);

    store.load({ nodes: [textNode("z", 900, 900)], edges: [] });
    expect(store.getNode("a")).toBeUndefined();
    expect(store.getNode("b")).toBeUndefined();
    expect(store.getNode("z")).toBeDefined();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
    expect(store.queryNodes({ minX: 0, minY: 0, maxX: 150, maxY: 150 })).toHaveLength(0);
    expect(store.queryNodes({ minX: 900, minY: 900, maxX: 1000, maxY: 1000 })).toHaveLength(1);
  });
});

describe("CanvasSceneStore spatial queries and z-order", () => {
  it("queries nodes, edges, containing nodes, and padded hit tests via rbush", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a", 0, 0), textNode("b", 200, 0), textNode("c", 400, 0)],
      edges: [edge("e-ab", "a", "b"), edge("e-bc", "b", "c")],
    });
    expect(ids(store.queryNodes({ minX: -10, minY: -10, maxX: 150, maxY: 150 }))).toEqual(["a"]);
    expect(ids(store.queryNodes({ minX: 150, minY: -10, maxX: 450, maxY: 150 }))).toEqual(["b", "c"]);
    expect(ids(store.queryEdges({ minX: 95, minY: 45, maxX: 105, maxY: 55 }))).toEqual(["e-ab"]);
    expect(ids(store.queryEdges({ minX: 0, minY: 0, maxX: 600, maxY: 100 }))).toEqual(["e-ab", "e-bc"]);
    expect(ids(store.getContainingNodes({ minX: -10, minY: -10, maxX: 250, maxY: 150 }))).toEqual(["a"]);
    expect(ids(store.getContainingNodes({ minX: 0, minY: 0, maxX: 500, maxY: 100 }))).toEqual(["a", "b", "c"]);
    expect(store.hitTestNode({ x: 50, y: 50 })?.id).toBe("a");
    expect(store.hitTestNode({ x: 105, y: 50 })).toBeNull();
    expect(store.hitTestNode({ x: 105, y: 50 }, 10)?.id).toBe("a");
    expect(store.hitTestNode({ x: 195, y: 50 }, 10)?.id).toBe("b");
    expect(store.hitTestNode({ x: 1000, y: 1000 })).toBeNull();
  });

  it("orders hit tests with cards above groups and smaller groups above larger groups", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [
        textNode("card", 60, 60, 50, 50),
        groupNode("small", 50, 50, 200, 200),
        groupNode("large", 0, 0, 600, 600),
      ],
      edges: [],
    });
    expect(store.hitTestNode({ x: 70, y: 70 })?.id).toBe("card");
    expect(store.hitTestNode({ x: 150, y: 150 })?.id).toBe("small");
    expect(store.hitTestNode({ x: 500, y: 500 })?.id).toBe("large");

    store.addNode(groupNode("tiny", 100, 100, 50, 50));
    expect(store.hitTestNode({ x: 105, y: 105 })?.id).toBe("card");
    expect(store.hitTestNode({ x: 120, y: 120 })?.id).toBe("tiny");
    store.removeNodes(["card"]);
    expect(store.hitTestNode({ x: 70, y: 70 })?.id).toBe("small");
    expect(store.hitTestNode({ x: 120, y: 120 })?.id).toBe("tiny");
  });
});

describe("CanvasSceneStore adjacency and cascading removal", () => {
  it("tracks incoming, outgoing, and self-loop edges once per node", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 300, 0), textNode("c", 600, 0)],
      edges: [edge("e1", "a", "b"), edge("e2", "b", "c"), edge("e3", "b", "b")],
    });
    expect(ids(store.getEdgesForNode("b")).sort()).toEqual(["e1", "e2", "e3"]);
    expect(ids(store.getEdgesForNode("a"))).toEqual(["e1"]);
    expect(store.getEdgesForNode("missing")).toEqual([]);
  });

  it("removes incident edges when a node is deleted", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 300, 0), textNode("c", 600, 0)],
      edges: [edge("e1", "a", "b"), edge("e2", "b", "c"), edge("e3", "a", "a")],
    });
    store.removeNodes(["a"]);
    expect(store.getNode("a")).toBeUndefined();
    expect(store.getEdge("e1")).toBeUndefined();
    expect(store.getEdge("e3")).toBeUndefined();
    expect(store.getEdge("e2")).toBeDefined();
    expect(store.edges.size).toBe(1);
    expect(ids(store.getEdgesForNode("b"))).toEqual(["e2"]);
    expect(store.queryNodes({ minX: 0, minY: 0, maxX: 100, maxY: 100 })).toEqual([]);

    store.removeNodes(["b", "missing"]);
    expect(store.getEdge("e2")).toBeUndefined();
    expect(store.edges.size).toBe(0);
    expect(store.getNode("c")).toBeDefined();
  });

  it("restores nodes, edges, indexes, and adjacency across undo/redo", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 300, 0)],
      edges: [edge("e1", "a", "b")],
    });
    store.removeNodes(["a"]);
    expect(store.nodes.size).toBe(1);
    expect(store.edges.size).toBe(0);

    expect(store.undo()).toBe(true);
    expect(store.getNode("a")).toBeDefined();
    expect(store.getEdge("e1")).toBeDefined();
    expect(ids(store.getEdgesForNode("b"))).toEqual(["e1"]);
    expect(store.queryNodes({ minX: 0, minY: 0, maxX: 100, maxY: 100 })).toHaveLength(1);
    expect(store.queryEdges({ minX: 95, minY: 45, maxX: 105, maxY: 55 })).toHaveLength(1);

    expect(store.redo()).toBe(true);
    expect(store.getNode("a")).toBeUndefined();
    expect(store.edges.size).toBe(0);
  });
});

describe("CanvasSceneStore mutations, dirty pipeline, and flushMoved", () => {
  it("defers node and incident edge index updates until flushMoved and reports dirty ids", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 500, 0), textNode("c", 1000, 0)],
      edges: [edge("e1", "a", "b"), edge("e2", "b", "c")],
    });
    store.clearDirty();
    store.moveNodes(["a"], 2000, 0);
    const oldBox = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    const newBox = { minX: 2000, minY: 0, maxX: 2100, maxY: 100 };
    expect(store.queryNodes(oldBox)).toHaveLength(1);
    expect(store.queryNodes(newBox)).toHaveLength(0);
    const oldEdgeBox = { minX: 95, minY: 45, maxX: 105, maxY: 55 };
    const newEdgeBox = { minX: 2090, minY: 45, maxX: 2110, maxY: 55 };
    expect(store.queryEdges(oldEdgeBox)).toHaveLength(1);
    expect(store.queryEdges(newEdgeBox)).toHaveLength(0);

    const flushed = store.flushMoved();
    expect(flushed.nodes).toContain("a");
    expect(flushed.edges).toContain("e1");
    expect(flushed.edges).not.toContain("e2");
    expect(flushed.nodes).not.toContain("b");
    expect(store.queryNodes(oldBox)).toHaveLength(0);
    expect(store.queryNodes(newBox)).toHaveLength(1);
    expect(store.queryEdges(oldEdgeBox)).toHaveLength(0);
    expect(store.queryEdges(newEdgeBox)).toHaveLength(1);

    store.clearDirty(["a", "e1"]);
    expect(store.flushMoved()).toEqual({ nodes: [], edges: [] });
  });

  it("reindexes resized nodes and rebuilt edge boxes on flush", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 300, 0)],
      edges: [edge("e1", "a", "b")],
    });
    store.clearDirty();
    store.resizeNode("b", 250, 200);
    expect(store.queryNodes({ minX: 500, minY: 0, maxX: 550, maxY: 50 })).toHaveLength(0);
    const dirty = store.flushMoved();
    expect(dirty.nodes).toContain("b");
    expect(dirty.edges).toContain("e1");
    expect(store.queryNodes({ minX: 500, minY: 0, maxX: 550, maxY: 50 })).toHaveLength(1);
    expect(store.getNode("b")).toMatchObject({ width: 250, height: 200 });
  });

  it("updates nodes, updates edge endpoints and adjacency, and rejects dangling edges", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [textNode("a"), textNode("b", 300, 0), textNode("c", 600, 0)],
      edges: [edge("e1", "a", "b")],
    });
    store.updateNode("a", { text: "renamed", color: "2" });
    expect(store.getNode("a")).toMatchObject({ text: "renamed", color: "2" });
    expect(store.flushMoved().nodes).toContain("a");

    store.updateEdge("e1", { toNode: "c", label: "new", color: "3" });
    expect(store.getEdge("e1")).toMatchObject({
      toNode: "c", toSide: "left", label: "new", color: "3",
    });
    expect(store.getEdgesForNode("b")).toEqual([]);
    expect(ids(store.getEdgesForNode("c"))).toEqual(["e1"]);

    store.addEdge(edge("bad", "a", "missing"));
    expect(store.getEdge("bad")).toBeUndefined();
    store.addEdge(edge("e2", "a", "c", { fromSide: "bottom", toSide: "top" }));
    expect(ids(store.getEdgesForNode("a")).sort()).toEqual(["e1", "e2"]);
    const e2 = store.serialize().edges!.find((item) => item.id === "e2")!;
    expect(e2).toMatchObject({ fromSide: "bottom", toSide: "top" });
  });

  it("batches notifications and optionally records one history entry", () => {
    const store = new CanvasSceneStore();
    store.load({ nodes: [textNode("a")], edges: [] });
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });
    store.batch(
      () => {
        store.addNode(textNode("b", 300, 0));
        store.addEdge(edge("e1", "a", "b"));
      },
      { recordHistory: true },
    );
    expect(notifications).toBe(1);
    expect(store.nodes.size).toBe(2);
    expect(store.edges.size).toBe(1);
    expect(store.undo()).toBe(true);
    expect(store.nodes.size).toBe(1);
    expect(store.edges.size).toBe(0);
    expect(notifications).toBe(2);
    expect(store.redo()).toBe(true);
    expect(store.nodes.size).toBe(2);
    expect(store.edges.size).toBe(1);
    expect(notifications).toBe(3);
    unsubscribe();
    store.addNode(textNode("c", 600, 0));
    expect(notifications).toBe(3);
  });
});

describe("CanvasSceneStore history ring and overrideHistory", () => {
  it("keeps a 100-entry ring and supports repeated undo/redo", () => {
    const store = new CanvasSceneStore({ now: () => 1000 });
    store.load({ nodes: [], edges: [] });
    for (let index = 0; index < 120; index += 1) {
      store.addNode(textNode(`n-${index}`, index * 200, 0));
    }
    expect(store.nodes.size).toBe(120);
    let undos = 0;
    while (store.undo()) undos += 1;
    expect(undos).toBe(99);
    expect(store.canUndo).toBe(false);
    expect(store.nodes.size).toBe(21);
    expect(store.getNode("n-0")).toBeDefined();
    expect(store.getNode("n-20")).toBeDefined();
    expect(store.getNode("n-21")).toBeUndefined();

    let redos = 0;
    while (store.redo()) redos += 1;
    expect(redos).toBe(99);
    expect(store.canRedo).toBe(false);
    expect(store.nodes.size).toBe(120);
    expect(store.getNode("n-119")).toBeDefined();
  });

  it("coalesces rapid continuous edits and splits after the 250ms window", () => {
    let now = 0;
    const store = new CanvasSceneStore({ now: () => now });
    store.load({ nodes: [textNode("a")], edges: [] });
    store.updateNode("a", { text: "one" });
    now = 100;
    store.updateNode("a", { text: "two" });
    now = 400;
    store.updateNode("a", { text: "three" });
    expect(store.undo()).toBe(true);
    expect(store.serialize().nodes![0]).toMatchObject({ text: "two" });
    expect(store.undo()).toBe(true);
    expect(store.serialize().nodes![0]).toMatchObject({ text: "a" });
    expect(store.canUndo).toBe(false);
  });

  it("overrideHistory folds an automatic resize into the current entry", () => {
    const store = new CanvasSceneStore();
    store.load({ nodes: [], edges: [] });
    store.addNode({
      id: "img", type: "file", file: "photo.png", x: 0, y: 0, width: 400, height: 400,
    });
    store.resizeNode("img", 200, 200);
    store.overrideHistory();
    expect(store.undo()).toBe(true);
    expect(store.nodes.size).toBe(0);
    expect(store.canRedo).toBe(true);
    expect(store.redo()).toBe(true);
    expect(store.getNode("img")).toMatchObject({ width: 200, height: 200 });
  });

  it("pushHistory records a deduplicated explicit snapshot and supports branching", () => {
    const store = new CanvasSceneStore();
    store.load({ nodes: [textNode("a")], edges: [] });
    store.addNode(textNode("b", 300, 0));
    store.pushHistory();
    expect(store.undo()).toBe(true);
    expect(store.nodes.size).toBe(1);
    expect(store.canRedo).toBe(true);
    store.addNode(textNode("c", 600, 0));
    expect(store.canRedo).toBe(false);
    expect(store.undo()).toBe(true);
    expect(store.getNode("c")).toBeUndefined();
    expect(store.getNode("a")).toBeDefined();
  });
});
