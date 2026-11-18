import { beforeEach, describe, expect, it, vi } from "vitest";

import { createInteractions, type InteractionsContext } from "./interactions";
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

/**
 * Sim stub: the drag contract is about *what the pointer layer asks the sim to
 * do*, which is exactly where the "node seems stopped" bug lived (pin without a
 * render-visible write, and a pin that outlived its gesture).
 */
interface SimStub {
  pin: ReturnType<typeof vi.fn>;
  unpin: ReturnType<typeof vi.fn>;
  reheat: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  ready: boolean;
  settled: boolean;
}

function makeSim(): SimStub {
  return {
    pin: vi.fn(),
    unpin: vi.fn(),
    reheat: vi.fn(),
    setPosition: vi.fn(),
    ready: true,
    settled: false,
  };
}

function makeContext(sim: SimStub): InteractionsContext {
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
    worker: { current: null },
    sim: { current: sim as never },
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
  let sim: SimStub;
  let ctx: InteractionsContext;
  let handlers: ReturnType<typeof createInteractions>;

  beforeEach(() => {
    sim = makeSim();
    ctx = makeContext(sim);
    handlers = createInteractions(ctx);
  });

  it("pins the node, writes the position the scene samples, and reheats", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(48, 44));

    expect(sim.pin).toHaveBeenCalledWith(1, 48, 44);
    // The scene samples the sim state texture, not the CPU mirror: without this
    // write the node only moves once per (slow) physics step.
    expect(sim.setPosition).toHaveBeenCalledWith(1, 48, 44);
    expect(sim.reheat).toHaveBeenCalled();
  });

  it("does not treat a 3px jitter as a drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(22, 22));

    expect(sim.pin).not.toHaveBeenCalled();
    expect(ctx.drag.current).not.toBeNull();
  });

  it("unpins and reheats on release", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(60, 60));
    handlers.onUp({ clientX: 60, clientY: 60, button: 0 } as MouseEvent);

    expect(sim.unpin).toHaveBeenCalled();
    expect(sim.reheat).toHaveBeenCalled();
    expect(ctx.drag.current).toBeNull();
  });

  it("releases the pin when the pointer leaves the canvas mid-drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(60, 60));
    handlers.onLeave();

    // The bug: mouseleave dropped the drag but kept the pin, so that node was
    // parked at its last position forever and the layout could never relax.
    expect(sim.unpin).toHaveBeenCalled();
    expect(sim.reheat).toHaveBeenCalled();
    expect(ctx.drag.current).toBeNull();
  });

  it("releases the pin when the window loses focus mid-drag", () => {
    handlers.onDown(down(20, 20));
    handlers.onMove(move(60, 60));
    handlers.onBlur();

    expect(sim.unpin).toHaveBeenCalled();
    expect(sim.reheat).toHaveBeenCalled();
  });

  it("does not reheat the settled simulation for a click", () => {
    handlers.onDown(down(20, 20));
    handlers.onUp({ clientX: 20, clientY: 20, button: 0 } as MouseEvent);

    expect(sim.unpin).toHaveBeenCalled();
    expect(sim.reheat).not.toHaveBeenCalled();
    expect(ctx.openNote.current).toHaveBeenCalledWith("b.md", "current");
  });
});

describe("graph timelapse picking", () => {
  it("refuses a drag whose hit is still hidden by the reveal mask", () => {
    const sim = makeSim();
    const ctx = makeContext(sim);
    // The spatial stub picks node 1; its timelapse reveal is still 0.
    ctx.timelapseReveal = { current: new Float32Array([1, 0]) };
    const hidden = createInteractions(ctx);

    hidden.onDown(down(20, 20));

    expect(sim.pin).not.toHaveBeenCalled();
    expect(ctx.drag.current).toBeNull();
  });
});
