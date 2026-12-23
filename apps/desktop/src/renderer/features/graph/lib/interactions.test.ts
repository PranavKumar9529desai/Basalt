import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createInteractions,
  type InteractionsContext,
  type PendingStepPatch,
} from "./interactions";
import { createCameraKeys } from "./cameraKeys";

const WIDTH = 400;
const HEIGHT = 300;

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: WIDTH,
      bottom: HEIGHT,
      width: WIDTH,
      height: HEIGHT,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(canvas, "clientWidth", { value: WIDTH });
  Object.defineProperty(canvas, "clientHeight", { value: HEIGHT });
  return canvas;
}

function makeContext(
  queueStep: (patch: PendingStepPatch) => void,
): InteractionsContext {
  const frame = {
    positions: new Float32Array([10, 10, 50, 50]),
    nodeCount: 2,
    alpha: 1,
  };
  return {
    canvas: makeCanvas(),
    view: { current: { scale: 1, ox: 0, oy: 0, placed: true } },
    cameraMotion: { current: null },
    frame: { current: frame },
    drag: { current: null },
    pan: { current: null },
    down: { current: null },
    hover: { current: -1 },
    activeMap: { current: [0, 1] },
    activeAdj: { current: [[1], [0]] },
    activeEdgeAdj: { current: [[], []] },
    activeEdges: { current: new Uint32Array([0, 1]) },
    flags: { current: new Float32Array(2) },
    flagsDirty: { current: false },
    edgeFlags: { current: new Float32Array(1) },
    edgeFlagsDirty: { current: false },
    hoverEdgeFull: { current: -1 },
    isTag: { current: [false, false] },
    isFolder: { current: [false, false] },
    isUnresolved: { current: [false, false] },
    paths: { current: ["a.md", "b.md"] },
    renderer: { current: null },
    spatialGrid: { current: { count: 2, pick: () => 1 } },
    controls: { current: { nodeSizeMult: 1 } },
    excerptCache: { current: new Map() },
    hoverFetch: { current: 0 },
    hoverFull: { current: -1 },
    dirty: { current: false },
    lastWheel: { current: Number.NEGATIVE_INFINITY },
    keys: { current: createCameraKeys() },
    panVelocity: { current: { x: 0, y: 0 } },
    queueStep,
    hoverPointer: { current: null },
    openNote: { current: vi.fn() },
    setMenu: vi.fn(),
    setHover: vi.fn(),
    setPreview: vi.fn(),
    setQuery: vi.fn(),
    openFile: vi.fn(async () => ""),
    toScreen: (x: number, y: number) => [x, y],
    toWorld: (x: number, y: number) => [x, y],
  } as unknown as InteractionsContext;
}

const down = (x: number, y: number) =>
  ({ clientX: x, clientY: y, button: 0 }) as MouseEvent;
const move = (x: number, y: number) =>
  ({ clientX: x, clientY: y, buttons: 1 }) as MouseEvent;

describe("graph drag", () => {
  let queueStep: ReturnType<typeof vi.fn<(patch: PendingStepPatch) => void>>;
  let ctx: InteractionsContext;
  let handlers: ReturnType<typeof createInteractions>;

  beforeEach(() => {
    queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    ctx = makeContext(queueStep);
    handlers = createInteractions(ctx);
  });

  it("writes optimistic drag position and queues pin with alphaTarget 0.3", () => {
    vi.useFakeTimers();
    try {
      handlers.onDown(down(20, 20));
      handlers.onMove(move(48, 44));

      expect(ctx.frame.current!.positions[2]).toBe(48);
      expect(ctx.frame.current!.positions[3]).toBe(44);
      handlers.onUp({ clientX: 48, clientY: 44, button: 0 } as MouseEvent);
      expect(queueStep).toHaveBeenCalledWith({
        pin: { index: 1, x: 48, y: 44 },
        alphaTarget: 0.3,
      });
      expect(queueStep).toHaveBeenCalledWith({
        unpin: true,
        alphaTarget: 0.0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not treat a 3px jitter as a drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(22, 22));

    expect(queueStep).not.toHaveBeenCalled();
    expect(ctx.drag.current).not.toBeNull();
  });

  it("releases the pin when the pointer leaves the canvas mid-drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(60, 60));
    handlers.onLeave();

    expect(queueStep).toHaveBeenCalledWith({ unpin: true, alphaTarget: 0.0 });
    expect(ctx.drag.current).toBeNull();
  });

  it("releases the pin when the window loses focus mid-drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(60, 60));
    handlers.onBlur();

    expect(queueStep).toHaveBeenCalledWith({ unpin: true, alphaTarget: 0.0 });
    expect(ctx.drag.current).toBeNull();
  });

  it("does not queue unpin for a click and opens the note", () => {
    handlers.onDown(down(20, 20));
    handlers.onUp({ clientX: 20, clientY: 20, button: 0 } as MouseEvent);

    expect(queueStep).not.toHaveBeenCalled();
    expect(ctx.openNote.current).toHaveBeenCalledWith("b.md", "current");
  });
});

describe("graph timelapse picking", () => {
  it("refuses a drag whose hit is still hidden by the reveal mask", () => {
    const queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    const ctx = makeContext(queueStep);
    ctx.timelapseReveal = { current: new Float32Array([1, 0]) };
    const hidden = createInteractions(ctx);

    hidden.onDown(down(20, 20));

    expect(queueStep).not.toHaveBeenCalled();
    expect(ctx.drag.current).toBeNull();
  });
});

describe("graph drag highlight and node spotlight", () => {
  it("keeps grabbed node and incident edges highlighted mid-drag and clears preview/tooltip", () => {
    const queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    const ctx = makeContext(queueStep);
    ctx.activeEdgeAdj = { current: [[0], [0]] };
    const setHasHover = vi.fn();
    const setHoverSpotlight = vi.fn();
    const setNodeSpotlight = vi.fn();
    ctx.renderer = {
      current: {
        setHasHover,
        setHoverSpotlight,
        setNodeSpotlight,
      },
    } as unknown as InteractionsContext["renderer"];
    // Keep canvas marked connected for flushHover on drag end.
    Object.defineProperty(ctx.canvas, "isConnected", { value: true });

    let pickResult = 1;
    ctx.spatialGrid = {
      current: { count: 2, pick: () => pickResult },
    } as unknown as InteractionsContext["spatialGrid"];

    const handlers = createInteractions(ctx);

    // Grab node 1 directly without prior hover move.
    handlers.onDown(down(50, 50));
    expect(ctx.hover.current).toBe(1);
    expect(ctx.setPreview).toHaveBeenCalledWith(null);
    expect(setHasHover).toHaveBeenCalledWith(true);
    expect(setHoverSpotlight).toHaveBeenCalledWith(new Uint32Array([0, 1]));
    expect(setNodeSpotlight).toHaveBeenCalledWith(1, [0]);

    // Dragging past 5px threshold dismisses floating hover tooltip but keeps spotlight.
    handlers.onMove(move(80, 80));
    expect(ctx.setHover).toHaveBeenCalledWith(null);
    expect(ctx.hover.current).toBe(1);
    expect(setNodeSpotlight).not.toHaveBeenCalledWith(-1, null);

    // Releasing when pointer has left the node clears hover and node spotlight.
    pickResult = -1;
    handlers.onUp({ clientX: 80, clientY: 80, button: 0 } as MouseEvent);
    expect(ctx.hover.current).toBe(-1);
    expect(setNodeSpotlight).toHaveBeenCalledWith(-1, null);
  });

  it("clears hover spotlight when pressing empty space", () => {
    const queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    const ctx = makeContext(queueStep);
    const setNodeSpotlight = vi.fn();
    ctx.renderer = {
      current: {
        setHasHover: vi.fn(),
        setHoverSpotlight: vi.fn(),
        setNodeSpotlight,
      },
    } as unknown as InteractionsContext["renderer"];
    ctx.hover.current = 1;
    ctx.spatialGrid = {
      current: { count: 2, pick: () => -1 },
    } as unknown as InteractionsContext["spatialGrid"];

    const handlers = createInteractions(ctx);
    handlers.onDown(down(200, 200));

    expect(ctx.hover.current).toBe(-1);
    expect(setNodeSpotlight).toHaveBeenCalledWith(-1, null);
  });

  it("clears node/edge flags with the spotlight so stale culled nodes cannot vanish", () => {
    const queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    const ctx = makeContext(queueStep);
    const setHoverSpotlight = vi.fn();
    ctx.renderer = {
      current: {
        setHasHover: vi.fn(),
        setHoverSpotlight,
        setNodeSpotlight: vi.fn(),
      },
    } as unknown as InteractionsContext["renderer"];
    ctx.spatialGrid = {
      current: { count: 2, pick: () => 0 },
    } as unknown as InteractionsContext["spatialGrid"];

    const handlers = createInteractions(ctx);
    handlers.onDown(down(20, 20));
    expect(Array.from(ctx.flags.current)).toEqual([1, 2]);

    // Leaving the canvas clears hover while the fade decays; the flag mask must
    // clear with the spotlight, not linger into the next hover.
    handlers.onLeave();
    expect(Array.from(ctx.flags.current)).toEqual([0, 0]);
    expect(Array.from(ctx.edgeFlags.current)).toEqual([0]);
    expect(ctx.flagsDirty.current).toBe(true);
    expect(ctx.edgeFlagsDirty.current).toBe(true);
    expect(setHoverSpotlight).toHaveBeenLastCalledWith(new Uint32Array(0));
    expect(ctx.hover.current).toBe(-1);
  });

  it("clears stale flags when hover starts from no previous hit", () => {
    const queueStep = vi.fn<(patch: PendingStepPatch) => void>();
    const ctx = makeContext(queueStep);
    ctx.activeMap.current = [0, 1, 2];
    ctx.activeAdj.current = [[1], [0], []];
    ctx.activeEdgeAdj = { current: [[0], [0], []] };
    ctx.flags.current = new Float32Array([2, 2, 2]);
    ctx.edgeFlags.current = new Float32Array([1]);
    ctx.hover.current = -1;
    ctx.renderer = {
      current: {
        setHasHover: vi.fn(),
        setHoverSpotlight: vi.fn(),
        setNodeSpotlight: vi.fn(),
      },
    } as unknown as InteractionsContext["renderer"];
    ctx.spatialGrid = {
      current: { count: 3, pick: () => 0 },
    } as unknown as InteractionsContext["spatialGrid"];

    const handlers = createInteractions(ctx);
    handlers.onDown(down(20, 20));

    expect(Array.from(ctx.flags.current)).toEqual([1, 2, 0]);
  });
});
