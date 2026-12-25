import { describe, expect, it, vi } from "vitest";
import type { GraphFrame } from "./types";
import { activateGraphRuntime, graphRuntimeDescriptor } from "./runtime";

function stepBuffer(nodeCount: number, coords: number[]): Uint8Array {
  const buffer = new ArrayBuffer(16 + coords.length * 4);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  bytes.set([0x42, 0x47, 0x53, 0x54], 0); // BGST
  view.setUint32(4, nodeCount, true);
  view.setFloat32(8, 0.5, true);
  bytes[12] = 1;
  coords.forEach((value, index) => {
    view.setFloat32(16 + index * 4, value, true);
  });
  return bytes;
}

function fakeCanvas() {
  return {
    style: {} as CSSStyleDeclaration,
    isConnected: true,
    clientWidth: 400,
    clientHeight: 300,
    getBoundingClientRect: () => ({ left: 0, top: 0 }) as DOMRect,
  } as unknown as HTMLCanvasElement;
}

describe("graph runtime activation", () => {
  it("exposes descriptor metadata and camera/key/motion state", () => {
    expect(graphRuntimeDescriptor).toMatchObject({ id: "graph", name: "graph" });
    expect(graphRuntimeDescriptor.activate).toBe(activateGraphRuntime);
    const runtime = activateGraphRuntime();
    expect(runtime.id).toBe("graph");
    expect(runtime.getSnapshot()).toMatchObject({
      camera: { scale: 1, ox: 0, oy: 0 },
      leafCount: 0,
    });

    runtime.openView(800, 600);
    expect(runtime.getCamera()).toEqual({ scale: 1, ox: 400, oy: 300 });
    expect(runtime.controller.isDefaultCamera()).toBe(false);
    expect(runtime.controller.toScreen(10, 20)).toEqual([410, 320]);
    expect(runtime.controller.toWorld(410, 320)).toEqual([10, 20]);

    expect(
      runtime.controller.applyCameraKey(
        { key: "ArrowRight", shiftKey: false },
        true,
      ),
    ).toBe(true);
    expect(runtime.controller.getCameraKeys().right).toBe(true);
    runtime.controller.applyCameraKey({ key: "Shift", shiftKey: true }, true);
    expect(runtime.controller.getCameraKeys().fast).toBe(true);
    runtime.controller.clearCameraKeys();
    expect(runtime.controller.getCameraKeys().right).toBe(false);

    const motion = runtime.controller.getCameraMotion();
    motion.targetScale = 2;
    expect(runtime.controller.nextZoomScale(-120)).toBeGreaterThan(2);
    expect(runtime.controller.nextZoomScale(240)).toBeLessThan(2);
    expect(runtime.controller.wheelPixels(1, 2)).toBe(80);
    runtime.controller.resetCameraMotion();
    expect(runtime.controller.getCameraMotion().targetScale).toBe(1);
    runtime.dispose();
  });

  it("computes forces, geometry, spatial picking, and arrows", () => {
    const runtime = activateGraphRuntime();
    expect(runtime.controller.sliderForce(0)).toBe(0);
    expect(runtime.controller.centerGravity(0.518)).toBeCloseTo(0.1, 3);
    expect(runtime.controller.linkStrength(1)).toBe(1);
    expect(runtime.controller.repelForce(10)).toBe(1000);

    const positions = new Float32Array([0, 0, 100, 0]);
    runtime.controller.rebuildGrid(positions);
    expect(runtime.controller.getSpatialGrid().count).toBe(2);
    expect(runtime.controller.pickNode(1, 1)).toBe(0);
    expect(runtime.controller.queryGridBounds(-5, -5, 5, 5)).toContain(0);

    const arrows = runtime.controller.buildArrows(
      positions,
      new Uint32Array([0, 1]),
      1,
      new Float32Array(6),
    );
    expect(arrows.length).toBe(6);
    expect(Number.isFinite(arrows[0])).toBe(true);
    runtime.controller.centerView(50, 0, 400, 300);
    expect(runtime.getCamera().ox).not.toBe(0);
    runtime.dispose();
  });

  it("decodes graph session wire frames and extracts note excerpts", () => {
    const runtime = activateGraphRuntime();
    const decoded = runtime.controller.decodeGraphSessionStep(
      stepBuffer(2, [1, 2, 3, 4]),
    );
    expect(decoded.nodeCount).toBe(2);
    expect(decoded.settled).toBe(true);
    expect(Array.from(decoded.positions)).toEqual([1, 2, 3, 4]);
    expect(runtime.controller.noteExcerpt("# Title\n\nHello **world**")).toBe(
      "Title\nHello world",
    );
    runtime.dispose();
  });

  it("registers leaves and emits bench frames", async () => {
    const runtime = activateGraphRuntime();
    const handle = {
      startProgression: () => {},
      startRadialProgression: () => {},
    };
    const registration = runtime.registerLeaf("tab-1", handle);
    expect(runtime.getSnapshot().leafCount).toBe(1);
    expect(runtime.controller.getLeaf("tab-1")).toBe(handle);
    registration.dispose();
    expect(runtime.controller.getLeaf("tab-1")).toBeUndefined();

    runtime.registerLeaf("tab-2", handle);
    const seq = runtime.controller.getFrameSeq();
    const frame: GraphFrame = {
      positions: new Float32Array([0, 0]),
      nodeCount: 1,
      alpha: 1,
    };
    runtime.controller.emitFrame(frame);
    await expect(runtime.controller.nextFrame(100, seq)).resolves.toBe(frame);
    runtime.reset();
    expect(runtime.getSnapshot().leafCount).toBe(0);

    runtime.dispose();
    expect(runtime.registerLeaf("tab-3", handle).dispose).toBeTypeOf("function");
    expect(runtime.getSnapshot().leafCount).toBe(0);
  });

  it("produces labels, theme colors, and interaction handlers", () => {
    const runtime = activateGraphRuntime();
    expect(runtime.labelText("folder/Meeting.md", false)).toBe("Meeting");
    expect(runtime.labelText("tag", true)).toBe("#tag");
    expect(runtime.labelTextAlpha(1)).toBe(1);
    expect(runtime.labelTextAlpha(0.125)).toBe(0);
    expect(
      runtime.wrapLabel((text) => text.length * 10, "one two three", 80),
    ).toEqual(["one two", "three"]);
    expect(runtime.parseCssColor01("#ff0000")).toEqual([1, 0, 0]);
    expect(runtime.parseCssColor01("not-a-color")).toBeNull();

    const fallback = runtime.getFallbackThemeColors();
    expect(fallback.note).toHaveLength(3);
    expect(runtime.readThemeColors().edge).toHaveLength(3);
    const colors = runtime.buildColorArray([0, 1], {
      colors: fallback,
      isTag: [true, false],
      isUnresolved: [false, true],
      paths: ["a.md", "b.md"],
      attach: [false, false],
    });
    expect(colors).toHaveLength(6);
    for (let i = 0; i < 3; i += 1) {
      expect(colors[i]).toBeCloseTo(fallback.tag[i]!, 5);
    }
    const alphas = runtime.buildAlphaArray([0, 1], {
      colors: fallback,
      isTag: [true, false],
      isUnresolved: [false, true],
      paths: ["a.md", "b.md"],
      attach: [false, false],
    });
    expect(Array.from(alphas)).toEqual([1, 0.5]);

    const ctx = {
      canvas: fakeCanvas(),
      keys: { current: runtime.controller.getCameraKeys() },
      lastWheel: { current: Number.NEGATIVE_INFINITY },
      dirty: { current: false },
      panVelocity: { current: { x: 0, y: 0 } },
      drag: { current: null },
      view: { current: runtime.getCamera() },
      cameraMotion: { current: null },
    };
    const handlers = runtime.createInteractions(
      ctx as unknown as Parameters<typeof runtime.createInteractions>[0],
    );
    vi.stubGlobal("HTMLElement", class {});
    try {
      let prevented = false;
      handlers.onKeyDown({
        key: "ArrowRight",
        shiftKey: false,
        repeat: false,
        target: null,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as KeyboardEvent);
      expect(prevented).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(ctx.keys.current.right).toBe(true);
    handlers.onBlur();
    expect(ctx.keys.current.right).toBe(false);
    handlers.destroy();
    runtime.dispose();
  });
});
