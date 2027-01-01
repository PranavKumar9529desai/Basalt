// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasDocument } from "../types";
import { CanvasEdgeRenderer } from "../render/edgeRenderer";
import { CanvasNodeRenderer } from "../render/nodeRenderer";
import { CanvasCamera } from "./camera";
import { createCanvasInteractions, type CanvasInteractionDeps } from "./interactions";
import { CanvasSceneStore } from "./sceneStore";

interface Pt { x: number; y: number; }

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
});

function setup(doc: CanvasDocument, overrides: Partial<CanvasInteractionDeps> = {}) {
  const wrapper = document.createElement("div"), world = document.createElement("div");
  wrapper.className = "canvas-wrapper"; world.className = "canvas";
  wrapper.appendChild(world); document.body.appendChild(wrapper);
  const camera = new CanvasCamera(800, 600), store = new CanvasSceneStore();
  camera.setViewport(0, 0, 0, true); store.load(doc);
  const nodeRenderer = new CanvasNodeRenderer(world), edgeRenderer = new CanvasEdgeRenderer(world);
  let controller: ReturnType<typeof createCanvasInteractions>;
  const client = (p: Pt): Pt => ({ x: 400 + (p.x - camera.x) * camera.scale, y: 300 + (p.y - camera.y) * camera.scale });
  const sync = (): void => {
    nodeRenderer.sync(Array.from(store.nodes.values()), [], { zoom: camera.zoom, selectedIds: controller.selection });
    edgeRenderer.sync(Array.from(store.edges.values()), (id) => store.getNode(id), new Set(), controller.selection);
  };
  controller = createCanvasInteractions({ wrapperEl: wrapper, worldEl: world, store, camera, nodeRenderer, edgeRenderer, ...overrides });
  cleanups.push(() => { controller.destroy(); nodeRenderer.destroy(); edgeRenderer.destroy(); wrapper.remove(); });
  sync();
  return { wrapper, world, camera, store, nodeRenderer, edgeRenderer, controller, client, sync };
}

function mouse(type: string, target: EventTarget, at: Pt, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, ...init });
  target.dispatchEvent(event);
  return event;
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const text = (id: string, x: number, y: number, width = 100, height = 100) => ({ id, type: "text" as const, text: id, x, y, width, height });

describe("CanvasInteractionController marquee selection", () => {
  it("requires full containment for groups while cards intersect", () => {
    const { wrapper, world, controller, client } = setup({
      nodes: [
        { id: "g", type: "group", label: "g", x: 0, y: 0, width: 300, height: 200 },
        text("a", 50, 50),
        text("b", 250, 100),
      ],
    });
    mouse("pointerdown", world, client({ x: 20, y: 20 }));
    mouse("pointermove", window, client({ x: 80, y: 80 }));
    expect(wrapper.querySelector<HTMLElement>(".canvas-marquee")!.style.display).toBe("");
    mouse("pointerup", window, client({ x: 80, y: 80 }));
    expect([...controller.selection]).toEqual(["a"]);

    mouse("pointerdown", world, client({ x: -10, y: -10 }));
    mouse("pointermove", window, client({ x: 310, y: 210 }));
    mouse("pointerup", window, client({ x: 310, y: 210 }));
    expect(new Set(controller.selection)).toEqual(new Set(["g", "a", "b"]));

    mouse("pointerdown", world, client({ x: 380, y: 50 }));
    mouse("pointermove", window, client({ x: 200, y: 250 }));
    mouse("pointerup", window, client({ x: 200, y: 250 }));
    expect(controller.selection.has("g")).toBe(false);
    expect(controller.selection.has("b")).toBe(true);
  });
});

describe("CanvasInteractionController selection drag", () => {
  it("drags group children and locks the dominant axis with Shift", () => {
    const { store, nodeRenderer, controller, client } = setup({
      nodes: [
        { id: "g", type: "group", label: "g", x: 0, y: 0, width: 300, height: 200 },
        text("c", 50, 50),
        text("n", 400, 300),
      ],
    });
    controller.selection.add("g");
    const groupEl = nodeRenderer.getNodeElement("g")!;
    mouse("pointerdown", groupEl, client({ x: 150, y: 100 }));
    mouse("pointermove", window, client({ x: 170, y: 140 }));
    mouse("pointerup", window, client({ x: 170, y: 140 }));
    expect(store.getNode("g")).toMatchObject({ x: 20, y: 40 });
    expect(store.getNode("c")).toMatchObject({ x: 70, y: 90 });
    expect(store.getNode("n")).toMatchObject({ x: 400, y: 300 });

    const cardEl = nodeRenderer.getNodeElement("n")!;
    mouse("pointerdown", cardEl, client({ x: 450, y: 350 }));
    mouse("pointermove", window, client({ x: 500, y: 360 }), { shiftKey: true });
    mouse("pointerup", window, client({ x: 500, y: 360 }), { shiftKey: true });
    expect(store.getNode("n")).toMatchObject({ x: 450, y: 300 });

    mouse("pointerdown", cardEl, client({ x: 500, y: 350 }));
    mouse("pointermove", window, client({ x: 510, y: 400 }), { shiftKey: true });
    mouse("pointerup", window, client({ x: 510, y: 400 }), { shiftKey: true });
    expect(store.getNode("n")).toMatchObject({ x: 450, y: 350 });
  });
});

describe("CanvasInteractionController context menu", () => {
  it("selects the right-clicked target unless it is already selected", () => {
    const onContextMenu = vi.fn();
    const { wrapper, nodeRenderer, controller, client } = setup(
      {
        nodes: [text("a", 0, 0), text("b", 200, 0)],
        edges: [{ id: "e1", fromNode: "a", toNode: "b" }],
      },
      { onContextMenu },
    );
    expect(controller.selection.add).toBe(Set.prototype.add);
    controller.selection.add("a");
    const bEl = nodeRenderer.getNodeElement("b")!;
    mouse("contextmenu", bEl, client({ x: 250, y: 50 }), { button: 2 });
    expect([...controller.selection]).toEqual(["b"]);
    expect(onContextMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "node", id: "b" }),
      client({ x: 250, y: 50 }),
    );
    controller.selection.add("a");
    mouse("contextmenu", bEl, client({ x: 250, y: 50 }), { button: 2 });
    expect(new Set(controller.selection)).toEqual(new Set(["a", "b"]));
    const edgeEl = wrapper.querySelector('[data-edge-id="e1"]')!;
    mouse("contextmenu", edgeEl, client({ x: 100, y: 50 }), { button: 2 });
    expect([...controller.selection]).toEqual(["e1"]);
    expect(onContextMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "edge", id: "e1" }),
      client({ x: 100, y: 50 }),
    );
  });
});

describe("CanvasInteractionController edge interactions", () => {
  it("reattaches a dragged endpoint to a new node and deletes on empty drop", () => {
    const { store, edgeRenderer, client } = setup({
      nodes: [text("a", 0, 0), text("b", 300, 0), text("c", 600, 0)],
      edges: [
        { id: "e1", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left" },
        { id: "e2", fromNode: "b", toNode: "a", fromSide: "left", toSide: "right" },
      ],
    });
    const path1 = edgeRenderer.edgeContainerEl.querySelector<SVGPathElement>(
      'g[data-edge-id="e1"] path.canvas-interaction-path',
    )!;
    mouse("pointerdown", path1, client({ x: 100, y: 50 }));
    mouse("pointermove", window, client({ x: 600, y: 50 }));
    expect(edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]")).not.toBeNull();
    mouse("pointerup", window, client({ x: 600, y: 50 }));
    expect(store.getEdge("e1")).toMatchObject({
      fromNode: "c",
      fromSide: "left",
      toNode: "b",
      toSide: "left",
    });
    expect(edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]")).toBeNull();

    const path2 = edgeRenderer.edgeContainerEl.querySelector<SVGPathElement>(
      'g[data-edge-id="e2"] path.canvas-interaction-path',
    )!;
    mouse("pointerdown", path2, client({ x: 100, y: 50 }));
    mouse("pointermove", window, client({ x: 450, y: 400 }));
    mouse("pointerup", window, client({ x: 450, y: 400 }));
    expect(store.getEdge("e2")).toBeUndefined();
    expect(edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]")).toBeNull();
  });

  it("connects on a target drop and preserves the ghost when the edge-drop menu owns it", () => {
    const onEdgeDrop = vi.fn(() => true);
    const { wrapper, store, client, edgeRenderer, controller } = setup(
      { nodes: [text("a", 0, 0), text("b", 300, 0)] },
      { onEdgeDrop },
    );
    const point = wrapper.querySelector<HTMLElement>(
      '.canvas-node-connection-point[data-side="right"]',
    )!;
    mouse("pointerdown", point, client({ x: 100, y: 50 }));
    mouse("pointermove", window, client({ x: 300, y: 50 }));
    mouse("pointerup", window, client({ x: 300, y: 50 }));
    const edges = Array.from(store.edges.values());
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      fromNode: "a",
      fromSide: "right",
      toNode: "b",
      toSide: "left",
    });

    const drop = client({ x: 450, y: 300 });
    mouse("pointerdown", point, client({ x: 100, y: 50 }));
    mouse("pointermove", window, drop);
    mouse("pointerup", window, drop);
    expect(onEdgeDrop).toHaveBeenCalledWith(drop, { x: 450, y: 300 }, "a", "right");

    expect(
      edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]"),
    ).not.toBeNull();
    controller.clearConnectDraft();
    expect(
      edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]"),
    ).toBeNull();
  });

  it("clears the connect ghost when the edge-drop handoff declines ownership", () => {
    const onEdgeDrop = vi.fn(() => false);
    const { wrapper, client, edgeRenderer } = setup(
      { nodes: [text("a", 0, 0)] },
      { onEdgeDrop },
    );
    const point = wrapper.querySelector<HTMLElement>(
      '.canvas-node-connection-point[data-side="right"]',
    )!;
    const drop = client({ x: 450, y: 300 });
    mouse("pointerdown", point, client({ x: 100, y: 50 }));
    mouse("pointermove", window, drop);
    mouse("pointerup", window, drop);

    expect(onEdgeDrop).toHaveBeenCalledOnce();
    expect(
      edgeRenderer.edgeContainerEl.querySelector("[data-draft-edge]"),
    ).toBeNull();
  });

  it("excludes ancestor and descendant groups from new and reconnected edges", () => {
    const onEdgeDrop = vi.fn();
    const { wrapper, store, client } = setup(
      {
        nodes: [
          { id: "g", type: "group", label: "g", x: 0, y: 0, width: 300, height: 200 },
          text("child", 50, 50),
          text("other", 500, 0),
        ],
      },
      { onEdgeDrop },
    );
    const point = wrapper.querySelector<HTMLElement>(
      '.canvas-node-connection-point[data-side="right"]',
    )!;
    mouse("pointerdown", point, client({ x: 100, y: 100 }));
    mouse("pointermove", window, client({ x: 250, y: 150 }));
    mouse("pointerup", window, client({ x: 250, y: 150 }));
    expect(store.edges.size).toBe(0);
    expect(onEdgeDrop).toHaveBeenLastCalledWith(
      client({ x: 250, y: 150 }),
      { x: 250, y: 150 },
      "child",
      "right",
    );

    mouse("pointerdown", point, client({ x: 280, y: 100 }));
    mouse("pointermove", window, client({ x: 100, y: 100 }));
    mouse("pointerup", window, client({ x: 100, y: 100 }));
    expect(store.edges.size).toBe(0);
    expect(onEdgeDrop).toHaveBeenLastCalledWith(
      client({ x: 100, y: 100 }),
      { x: 100, y: 100 },
      "g",
      "right",
    );
  });

  it("excludes ancestor groups when reconnecting an edge", () => {
    const { store, edgeRenderer, client } = setup({
      nodes: [
        { id: "g", type: "group", label: "g", x: 0, y: 0, width: 300, height: 200 },
        text("child", 50, 50),
        text("other", 500, 0),
      ],
      edges: [{ id: "e1", fromNode: "child", toNode: "other", fromSide: "right", toSide: "left" }],
    });
    const path = edgeRenderer.edgeContainerEl.querySelector<SVGPathElement>(
      'g[data-edge-id="e1"] path.canvas-interaction-path',
    )!;
    mouse("pointerdown", path, client({ x: 500, y: 50 }));
    mouse("pointermove", window, client({ x: 250, y: 150 }));
    mouse("pointerup", window, client({ x: 250, y: 150 }));
    expect(store.getEdge("e1")).toBeUndefined();
  });
});

describe("CanvasInteractionController drag snapping and resize", () => {
  it("applies object snapping and renders .canvas-snaps guidelines", () => {
    const { world, store, nodeRenderer, controller, client } = setup(
      { nodes: [text("a", 0, 0), text("b", 200, 100)] },
      { snapToObjects: true },
    );
    controller.selection.add("b");
    const bEl = nodeRenderer.getNodeElement("b")!;
    mouse("pointerdown", bEl, client({ x: 250, y: 150 }));
    mouse("pointermove", window, client({ x: 155, y: 150 }));
    expect(store.getNode("b")!.x).toBe(100);
    expect(world.querySelector('.canvas-snaps [data-axis="x"]')).not.toBeNull();
    mouse("pointerup", window, client({ x: 155, y: 150 }));
    expect(store.getNode("b")).toMatchObject({ x: 100, y: 100 });
  });

  it("resizes single nodes with snapping, min size, and ratio lock", () => {
    const { world, store, client } = setup(
      { nodes: [text("a", 0, 0), text("b", 300, 0)] },
      { snapToObjects: true },
    );
    const resizer = world.querySelector<HTMLElement>('.canvas-node-resizer[data-resize="bottomright"]')!;
    mouse("pointerdown", resizer, client({ x: 100, y: 100 }));
    mouse("pointermove", window, client({ x: 295, y: 150 }));
    expect(store.getNode("a")).toMatchObject({ x: 0, y: 0, width: 300, height: 150 });
    expect(world.querySelector('.canvas-snaps [data-axis="x"]')).not.toBeNull();
    mouse("pointerup", window, client({ x: 295, y: 150 }));

    mouse("pointerdown", resizer, client({ x: 300, y: 150 }));
    mouse("pointermove", window, client({ x: -400, y: -400 }));
    mouse("pointerup", window, client({ x: -400, y: -400 }));
    expect(store.getNode("a")).toMatchObject({ x: 0, y: 0, width: 50, height: 50 });

    mouse("pointerdown", resizer, client({ x: 50, y: 50 }));
    mouse("pointermove", window, client({ x: 100, y: 60 }), { shiftKey: true });
    mouse("pointerup", window, client({ x: 100, y: 60 }), { shiftKey: true });
    expect(store.getNode("a")!.width).toBe(store.getNode("a")!.height);
  });

  it("disables snapping during drag and resize while the snap-override modifier is held", () => {
    const mod = /Mac|iPhone|iPad/i.test(navigator.platform ?? "")
      ? { ctrlKey: true }
      : { altKey: true };
    const dragging = setup(
      { nodes: [text("a", 0, 0), text("b", 200, 100)] },
      { snapToObjects: true },
    );
    dragging.controller.selection.add("b");
    const bEl = dragging.nodeRenderer.getNodeElement("b")!;
    mouse("pointerdown", bEl, dragging.client({ x: 250, y: 150 }));
    mouse("pointermove", window, dragging.client({ x: 155, y: 150 }), mod);
    expect(dragging.store.getNode("b")!.x).toBe(105);
    mouse("pointerup", window, dragging.client({ x: 155, y: 150 }), mod);

    const resizing = setup(
      { nodes: [text("a", 0, 0), text("b", 300, 0)] },
      { snapToObjects: true },
    );
    const resizer = resizing.world.querySelector<HTMLElement>(
      '.canvas-node-resizer[data-resize="bottomright"]',
    )!;
    mouse("pointerdown", resizer, resizing.client({ x: 100, y: 100 }));
    mouse("pointermove", window, resizing.client({ x: 295, y: 150 }), mod);
    expect(resizing.store.getNode("a")).toMatchObject({ width: 295, height: 150 });
    expect(resizing.world.querySelector('.canvas-snaps [data-axis="x"]')).toBeNull();
    mouse("pointerup", window, resizing.client({ x: 295, y: 150 }), mod);
  });
});

describe("CanvasInteractionController double-click creation", () => {
  it("creates a text card at the cursor on bare canvas double-click", () => {
    const { world, store, client } = setup({ nodes: [] });
    const at = client({ x: 120, y: 80 });
    mouse("dblclick", world, at);
    const nodes = Array.from(store.nodes.values());
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ type: "text", x: 120, y: 80, width: 250, height: 60 });
  });
});

describe("CanvasInteractionController keyboard", () => {
  it("supports undo/redo, arrow nudges including down = +y, and Mod+A", () => {
    const { wrapper, store, camera, controller } = setup({
      nodes: [text("n1", 100, 100)],
    });
    store.updateNode("n1", { x: 120 });
    key(wrapper, { key: "z", ctrlKey: true });
    expect(store.getNode("n1")!.x).toBe(100);
    key(wrapper, { key: "z", ctrlKey: true, shiftKey: true });
    expect(store.getNode("n1")!.x).toBe(120);
    key(wrapper, { key: "z", ctrlKey: true });
    key(wrapper, { key: "y", ctrlKey: true });
    expect(store.getNode("n1")!.x).toBe(120);

    controller.selection.add("n1");
    key(wrapper, { key: "ArrowDown" });
    expect(store.getNode("n1")).toMatchObject({ x: 120, y: 120 });
    key(wrapper, { key: "ArrowDown", shiftKey: true });
    expect(store.getNode("n1")!.y).toBe(camera.gridSpacing() * 11);
    key(wrapper, { key: "ArrowUp" });
    expect(store.getNode("n1")!.y).toBe(camera.gridSpacing() * 10);
    key(wrapper, { key: "ArrowLeft" });
    expect(store.getNode("n1")!.x).toBe(camera.gridSpacing() * 5);
    key(wrapper, { key: "ArrowRight", shiftKey: true });
    expect(store.getNode("n1")!.x).toBe(camera.gridSpacing() * 10);

    controller.selection.clear();
    key(wrapper, { key: "a", ctrlKey: true });
    expect([...controller.selection]).toEqual(["n1"]);
  });

  it("fits all or selection, deletes selection, and clears on Escape", () => {
    const { wrapper, store, camera, controller } = setup({
      nodes: [text("a", 0, 0), text("b", 2000, 1500)],
      edges: [{ id: "e1", fromNode: "a", toNode: "b" }],
    });
    key(wrapper, { key: "!", code: "Digit1", shiftKey: true });
    expect(camera.tx).toBe(1050);
    expect(camera.ty).toBe(800);
    expect(camera.tZoom).toBeLessThan(0);

    controller.selection.add("b");
    key(wrapper, { key: "@", code: "Digit2", shiftKey: true });
    expect(camera.tx).toBe(2050);
    expect(camera.ty).toBe(1550);
    expect(camera.tZoom).toBeCloseTo(0);

    controller.selection.clear();
    key(wrapper, { key: "a", metaKey: true });
    expect(new Set(controller.selection)).toEqual(new Set(["a", "b"]));

    controller.selection.clear();
    controller.selection.add("a");
    controller.selection.add("e1");
    key(wrapper, { key: "Delete" });
    expect(store.getNode("a")).toBeUndefined();
    expect(store.getEdge("e1")).toBeUndefined();
    expect(store.getNode("b")).toBeDefined();
    expect(controller.selection.size).toBe(0);

    controller.selection.add("b");
    key(wrapper, { key: "Escape" });
    expect(controller.selection.size).toBe(0);
  });
});

describe("CanvasInteractionController read-only mode", () => {
  it("blocks mutations while allowing selection, pan, zoom, fit, and Escape", () => {
    const onEdgeDrop = vi.fn();
    const onAddTextCard = vi.fn();
    const { wrapper, world, camera, store, nodeRenderer, controller, client, sync } = setup(
      {
        nodes: [text("a", 0, 0), text("b", 300, 0)],
        edges: [{ id: "e1", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left" }],
      },
      { onEdgeDrop, onAddTextCard },
    );
    store.updateNode("a", { x: 120 });
    controller.setReadonly(true);
    expect(controller.readonly).toBe(true);
    expect(wrapper.classList.contains("mod-readonly")).toBe(true);
    sync();

    const aEl = nodeRenderer.getNodeElement("a")!;
    mouse("pointerdown", aEl, client({ x: 170, y: 50 }));
    mouse("pointerup", window, client({ x: 170, y: 50 }));
    expect(controller.selection.has("a")).toBe(true);

    mouse("pointerdown", aEl, client({ x: 170, y: 50 }));
    mouse("pointermove", window, client({ x: 270, y: 150 }));
    mouse("pointerup", window, client({ x: 270, y: 150 }));
    expect(store.getNode("a")).toMatchObject({ x: 120, y: 0 });

    const resizer = world.querySelector<HTMLElement>('.canvas-node-resizer[data-resize="bottomright"]')!;
    mouse("pointerdown", resizer, client({ x: 220, y: 100 }));
    mouse("pointermove", window, client({ x: 320, y: 200 }));
    mouse("pointerup", window, client({ x: 320, y: 200 }));
    expect(store.getNode("a")).toMatchObject({ width: 100, height: 100 });

    key(wrapper, { key: "ArrowDown" });
    expect(store.getNode("a")!.y).toBe(0);
    key(wrapper, { key: "Delete" });
    expect(store.getNode("a")).toBeDefined();
    key(wrapper, { key: "z", ctrlKey: true });
    expect(store.getNode("a")!.x).toBe(120);

    const point = wrapper.querySelector<HTMLElement>(
      '.canvas-node-connection-point[data-side="right"]',
    )!;
    mouse("pointerdown", point, client({ x: 220, y: 50 }));
    mouse("pointermove", window, client({ x: 400, y: 50 }));
    mouse("pointerup", window, client({ x: 400, y: 50 }));
    expect(onEdgeDrop).not.toHaveBeenCalled();

    aEl.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: client({ x: 170, y: 50 }).x, clientY: client({ x: 170, y: 50 }).y }));
    expect(nodeRenderer.getEditingNodeId()).toBeNull();
    mouse("dblclick", world, client({ x: 500, y: 400 }));
    expect(onAddTextCard).not.toHaveBeenCalled();

    const before = { x: camera.x, y: camera.y };
    mouse("pointerdown", wrapper, { x: 400, y: 300 }, { button: 1 });
    mouse("pointermove", window, { x: 450, y: 320 });
    mouse("pointerup", window, { x: 450, y: 320 }, { button: 1 });
    expect(camera.x).toBeCloseTo(before.x - 50);
    expect(camera.y).toBeCloseTo(before.y - 20);
    wrapper.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true, cancelable: true, clientX: 400, clientY: 300, deltaY: -100, ctrlKey: true,
    }));
    expect(camera.tZoom).toBeGreaterThan(0);

    key(wrapper, { key: "!", code: "Digit1", shiftKey: true });
    expect(camera.tx).toBe(260);
    expect(camera.ty).toBe(50);
    controller.selection.clear();
    controller.selection.add("a");
    key(wrapper, { key: "@", code: "Digit2", shiftKey: true });
    expect(camera.tx).toBe(170);
    expect(camera.ty).toBe(50);
    controller.selection.add("b");
    key(wrapper, { key: "Escape" });
    expect(controller.selection.size).toBe(0);
  });
});

describe("Canvas interaction layer stacking and tracking", () => {
  it("stays above cards and follows the hovered node through selection, drag, resize, and editing", () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextFrameId;
      nextFrameId += 1;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frames.delete(id);
    });
    try {
      const { wrapper, world, store, nodeRenderer, controller, client, sync } = setup({
        nodes: [text("a", 0, 0), text("b", 300, 0)],
        edges: [],
      });
      const flushFrame = () => {
        const pending = Array.from(frames.values());
        frames.clear();
        for (const cb of pending) cb(performance.now());
      };
      const layer = world.querySelector<HTMLElement>(".canvas-node-interaction-layer")!;
      const aEl = nodeRenderer.getNodeElement("a")!;
      mouse("pointermove", wrapper, client({ x: 50, y: 50 }));
      flushFrame();
      expect(layer.style.display).toBe("");
      expect(layer.dataset.nodeId).toBe("a");
      expect(layer.querySelectorAll(".canvas-node-connection-point")).toHaveLength(4);
      expect(Number(world.style.getPropertyValue("--canvas-z-interaction"))).toBeGreaterThan(
        Number(aEl.style.zIndex),
      );

      mouse("pointerdown", aEl, client({ x: 50, y: 50 }));
      mouse("pointerup", window, client({ x: 50, y: 50 }));
      sync();
      expect(controller.selection.has("a")).toBe(true);
      expect(Number(world.style.getPropertyValue("--canvas-z-interaction"))).toBeGreaterThan(
        Number(aEl.style.zIndex),
      );

      mouse("pointerdown", aEl, client({ x: 50, y: 50 }));
      mouse("pointermove", window, client({ x: 90, y: 70 }));
      mouse("pointerup", window, client({ x: 90, y: 70 }));
      const moved = store.getNode("a")!;
      expect(moved).toMatchObject({ x: 40, y: 20 });
      const movedBox = { x: moved.x, y: moved.y, width: moved.width, height: moved.height };
      expect(layer.dataset.nodeId).toBe("a");
      expect(layer.style.transform).toBe(`translate(${movedBox.x}px, ${movedBox.y}px)`);

      const resizer = layer.querySelector<HTMLElement>(
        '.canvas-node-resizer[data-resize="bottomright"]',
      )!;
      mouse("pointerdown", resizer, client({ x: movedBox.x + movedBox.width, y: movedBox.y + movedBox.height }));
      mouse("pointermove", window, client({ x: movedBox.x + movedBox.width + 40, y: movedBox.y + movedBox.height + 20 }));
      mouse("pointerup", window, client({ x: movedBox.x + movedBox.width + 40, y: movedBox.y + movedBox.height + 20 }));
      const resized = store.getNode("a")!;
      expect(resized.width).toBeGreaterThan(movedBox.width);
      expect(layer.style.width).toBe(`${resized.width}px`);
      expect(layer.style.height).toBe(`${resized.height}px`);

      aEl.dispatchEvent(new MouseEvent("dblclick", {
        bubbles: true,
        clientX: client({ x: resized.x + 20, y: resized.y + 20 }).x,
        clientY: client({ x: resized.x + 20, y: resized.y + 20 }).y,
      }));
      expect(nodeRenderer.getEditingNodeId()).toBe("a");
      expect(layer.style.display).toBe("");
      expect(layer.dataset.nodeId).toBe("a");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
