// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasDocument } from "../types";
import { CanvasEdgeRenderer } from "../render/edgeRenderer";
import { CanvasNodeRenderer } from "../render/nodeRenderer";
import { CanvasCamera } from "./camera";
import { createCanvasInteractions, type CanvasInteractionDeps } from "./interactions";
import { CanvasSceneStore } from "./sceneStore";

interface Pt { x: number; y: number; }

const cleanups: Array<() => void> = [];
const frames = new Map<number, FrameRequestCallback>();
let nextFrameId = 1;

beforeEach(() => {
  frames.clear();
  nextFrameId = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
  frames.clear();
  vi.unstubAllGlobals();
});

function flushFrame(): void {
  const pending = Array.from(frames.values());
  frames.clear();
  for (const cb of pending) cb(performance.now());
}

function setup(doc: CanvasDocument, overrides: Partial<CanvasInteractionDeps> = {}) {
  const wrapper = document.createElement("div");
  wrapper.className = "canvas-wrapper";
  const world = document.createElement("div");
  world.className = "canvas";
  wrapper.appendChild(world);
  document.body.appendChild(wrapper);
  const camera = new CanvasCamera(800, 600);
  camera.setViewport(0, 0, 0, true);
  const store = new CanvasSceneStore();
  store.load(doc);
  const nodeRenderer = new CanvasNodeRenderer(world);
  const edgeRenderer = new CanvasEdgeRenderer(world);
  let controller: ReturnType<typeof createCanvasInteractions>;
  const client = (p: Pt): Pt => ({
    x: 400 + (p.x - camera.x) * camera.scale,
    y: 300 + (p.y - camera.y) * camera.scale,
  });
  const sync = (): void => {
    nodeRenderer.sync(Array.from(store.nodes.values()), [], {
      zoom: camera.zoom,
      selectedIds: controller.selection,
    });
  };
  controller = createCanvasInteractions({
    wrapperEl: wrapper,
    worldEl: world,
    store,
    camera,
    nodeRenderer,
    edgeRenderer,
    ...overrides,
  });
  cleanups.push(() => {
    controller.destroy();
    nodeRenderer.destroy();
    edgeRenderer.destroy();
    wrapper.remove();
  });
  sync();
  return { wrapper, world, camera, store, nodeRenderer, edgeRenderer, controller, client, sync };
}

function mouse(type: string, target: EventTarget, at: Pt, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x,
    clientY: at.y,
    button: 0,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const text = (id: string, x: number, y: number, width = 100, height = 100) =>
  ({ id, type: "text" as const, text: id, x, y, width, height });

const twoNodes = (): CanvasDocument => ({
  nodes: [text("a", 0, 0), text("b", 200, 0)],
  edges: [],
});

describe("Canvas group selection overlay", () => {
  it("shows the group box with 8 resizers for multi-selected nodes and hides it otherwise", () => {
    const { wrapper, world, store, nodeRenderer, controller, client } = setup(twoNodes());
    const layer = world.querySelector<HTMLElement>(".canvas-selection.mod-group-selection")!;
    expect(layer).not.toBeNull();
    const resizers = layer.querySelectorAll<HTMLElement>(":scope > .canvas-node-resizer");
    expect(resizers).toHaveLength(8);
    expect(layer.style.pointerEvents).toBe("none");
    expect(Array.from(resizers).every((resizer) => resizer.style.pointerEvents === "auto")).toBe(true);
    expect(layer.querySelectorAll(".canvas-node-connection-point")).toHaveLength(0);
    expect(layer.style.display).toBe("none");

    key(wrapper, { key: "a", ctrlKey: true });
    expect(layer.style.display).toBe("");
    expect(layer.style.left).toBe("-10px");
    expect(layer.style.top).toBe("-10px");
    expect(layer.style.width).toBe("320px");
    expect(layer.style.height).toBe("120px");

    key(wrapper, { key: "ArrowRight" });
    expect(controller.selection.has("a")).toBe(true);
    const left = Number.parseFloat(layer.style.left);
    expect(left).toBeCloseTo(store.getNode("a")!.x - 10);

    const aEl = nodeRenderer.getNodeElement("a")!;
    mouse("pointerdown", aEl, client({ x: 50, y: 50 }));
    mouse("pointerup", window, client({ x: 50, y: 50 }));
    expect([...controller.selection]).toEqual(["a"]);
    expect(layer.style.display).toBe("none");

    key(wrapper, { key: "Escape" });
    key(wrapper, { key: "a", ctrlKey: true });
    expect(layer.style.display).toBe("");
    controller.setReadonly(true);
    expect(layer.style.display).toBe("none");
    controller.setReadonly(false);
    expect(layer.style.display).toBe("");
  });

  it("drags the whole selection from an empty point inside the group box", () => {
    const { wrapper, world, store, controller, client } = setup(twoNodes());
    key(wrapper, { key: "a", ctrlKey: true });
    const hit = world.querySelector<HTMLElement>(".canvas-selection-hit")!;
    expect(hit).not.toBeNull();
    expect(hit.style.display).toBe("");

    mouse("pointerdown", hit, client({ x: 150, y: 50 }));
    mouse("pointerup", window, client({ x: 150, y: 50 }));
    expect([...controller.selection].sort()).toEqual(["a", "b"]);

    mouse("pointerdown", hit, client({ x: 150, y: 50 }));
    mouse("pointermove", window, client({ x: 180, y: 70 }));
    mouse("pointerup", window, client({ x: 180, y: 70 }));

    expect(store.getNode("a")).toMatchObject({ x: 30, y: 20 });
    expect(store.getNode("b")).toMatchObject({ x: 230, y: 20 });
  });

  it("clears group overlay DOM on destroy", () => {
    const { controller, wrapper } = setup(twoNodes());
    key(wrapper, { key: "a", ctrlKey: true });
    expect(wrapper.querySelector(".canvas-selection.mod-group-selection")).not.toBeNull();
    expect(wrapper.querySelector(".canvas-selection-hit")).not.toBeNull();
    controller.destroy();
    expect(wrapper.querySelector(".canvas-selection.mod-group-selection")).toBeNull();
    expect(wrapper.querySelector(".canvas-selection-hit")).toBeNull();
  });
});

describe("Canvas group resize geometry", () => {
  it("proportionally scales all selected nodes from a dragged group resizer", () => {
    const { wrapper, world, store, client } = setup(twoNodes());
    key(wrapper, { key: "a", ctrlKey: true });
    const resizer = world.querySelector<HTMLElement>(
      ".mod-group-selection .canvas-node-resizer[data-resize=\"bottomright\"]",
    )!;
    mouse("pointerdown", resizer, client({ x: 300, y: 100 }));
    mouse("pointermove", window, client({ x: 450, y: 150 }));
    mouse("pointerup", window, client({ x: 450, y: 150 }));
    expect(store.getNode("a")).toMatchObject({ x: 0, y: 0, width: 150, height: 150 });
    expect(store.getNode("b")).toMatchObject({ x: 300, y: 0, width: 150, height: 150 });
    const layer = world.querySelector<HTMLElement>(".canvas-selection.mod-group-selection")!;
    expect(layer.style.width).toBe("470px");
    expect(layer.style.height).toBe("170px");
  });

  it("clamps the group bbox so no selected node drops below 50x50", () => {
    const { wrapper, world, store, client } = setup(twoNodes());
    key(wrapper, { key: "a", ctrlKey: true });
    const resizer = world.querySelector<HTMLElement>(
      ".mod-group-selection .canvas-node-resizer[data-resize=\"bottomright\"]",
    )!;
    mouse("pointerdown", resizer, client({ x: 300, y: 100 }));
    mouse("pointermove", window, client({ x: -700, y: -900 }));
    mouse("pointerup", window, client({ x: -700, y: -900 }));
    expect(store.getNode("a")).toMatchObject({ x: 0, y: 0, width: 50, height: 50 });
    expect(store.getNode("b")).toMatchObject({ x: 100, y: 0, width: 50, height: 50 });
  });

  it("toggles aspect-ratio lock with Shift", () => {
    const plain = setup(twoNodes());
    key(plain.wrapper, { key: "a", ctrlKey: true });
    const plainResizer = plain.world.querySelector<HTMLElement>(
      ".mod-group-selection .canvas-node-resizer[data-resize=\"bottomright\"]",
    )!;
    mouse("pointerdown", plainResizer, plain.client({ x: 300, y: 100 }));
    mouse("pointermove", window, plain.client({ x: 400, y: 150 }));
    mouse("pointerup", window, plain.client({ x: 400, y: 150 }));
    const plainA = plain.store.getNode("a")!;
    const plainB = plain.store.getNode("b")!;
    expect(plainA.width).not.toBe(plainA.height);
    expect(plainB.width).not.toBe(plainB.height);
    const plainWidth = plainB.x + plainB.width - plainA.x;
    const plainHeight = plainA.height;

    const locked = setup(twoNodes());
    key(locked.wrapper, { key: "a", ctrlKey: true });
    const lockedResizer = locked.world.querySelector<HTMLElement>(
      ".mod-group-selection .canvas-node-resizer[data-resize=\"bottomright\"]",
    )!;
    mouse("pointerdown", lockedResizer, locked.client({ x: 300, y: 100 }), { shiftKey: true });
    mouse("pointermove", window, locked.client({ x: 400, y: 150 }), { shiftKey: true });
    mouse("pointerup", window, locked.client({ x: 400, y: 150 }), { shiftKey: true });
    const lockedA = locked.store.getNode("a")!;
    const lockedB = locked.store.getNode("b")!;
    expect(lockedA.width).toBe(lockedA.height);
    expect(lockedB.width).toBe(lockedB.height);
    const lockedWidth = lockedB.x + lockedB.width - lockedA.x;
    const lockedHeight = lockedA.height;
    expect(lockedWidth / lockedHeight).toBeCloseTo(3);
    expect(plainWidth / plainHeight).toBeCloseTo(400 / 150);
  });
});

describe("Canvas multi-selection interaction layer deferral", () => {
  it("hides the single-node layer when hovering a node in a multi-selection", () => {
    const { wrapper, world, controller, client } = setup(twoNodes());
    const layer = world.querySelector<HTMLElement>(".canvas-node-interaction-layer")!;
    controller.selection.add("a");
    mouse("pointermove", wrapper, client({ x: 50, y: 50 }));
    flushFrame();
    expect(layer.style.display).toBe("");
    expect(layer.dataset.nodeId).toBe("a");

    controller.selection.add("b");
    mouse("pointermove", wrapper, client({ x: 50, y: 50 }));
    flushFrame();
    expect(layer.style.display).toBe("none");
  });
});
