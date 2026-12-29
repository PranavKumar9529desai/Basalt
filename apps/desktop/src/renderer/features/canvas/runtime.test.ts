import { describe, expect, it, vi } from "vitest";
import type { BasaltView } from "@workspace/app-api";
import {
  activateCanvasRuntime,
  CANVAS_VIEW_DESCRIPTOR_META,
  canvasRuntimeDescriptor,
  createCanvasFeatureState,
  createCanvasViewDescriptor,
  installCanvasFeatureState,
} from "./runtime";
import { getCanvasFeatureState } from "./lib/canvasFeatureState";
import { EMPTY_GUIDELINES } from "./lib/guidelines";
import { createTextNode } from "./lib/nodeKinds";

describe("canvas runtime activation", () => {
  it("exposes descriptor metadata and pure controller helpers", () => {
    expect(canvasRuntimeDescriptor).toMatchObject({ id: "canvas", name: "canvas" });
    expect(canvasRuntimeDescriptor.activate).toBe(activateCanvasRuntime);
    const runtime = activateCanvasRuntime();
    expect(runtime.id).toBe("canvas");
    expect(runtime.getGuidelines()).toEqual({
      vertical: null,
      horizontal: null,
      verticalLines: [],
      horizontalLines: [],
    });
    expect(runtime.controller.classifyFileType("photo.png")).toBe("image");
    expect(runtime.controller.classifyFileType("voice.m4a")).toBe("audio");
    expect(runtime.controller.classifyFileType("note.md")).toBe("file");
    expect(runtime.controller.resolveCanvasColor("1")).toContain("--sat-accent-red");
    expect(runtime.controller.resolveCanvasColor(undefined, "fallback")).toBe("fallback");
    runtime.dispose();
  });

  it("describes the native canvas view with a lazy view factory", async () => {
    expect(CANVAS_VIEW_DESCRIPTOR_META).toMatchObject({
      type: "canvas",
      name: "Canvas",
      placement: "both",
      dataMode: "text",
      headerMode: "overlay",
      leafSurface: "canvas",
      canRename: true,
    });
    expect(CANVAS_VIEW_DESCRIPTOR_META.extensions).toEqual([".canvas"]);
    const inner = {
      type: "canvas",
      mount: vi.fn(),
      dispose: vi.fn(),
    } as unknown as BasaltView;
    const { createLazyBasaltView } = await import("../../app-shell/lazyView");
    const load = vi.fn(async () => inner);
    const descriptor = createCanvasViewDescriptor(() =>
      createLazyBasaltView("canvas", load),
    );
    expect(descriptor).toMatchObject(CANVAS_VIEW_DESCRIPTOR_META);
    const view = descriptor.createView!({} as never);
    expect(view.type).toBe("canvas");
    expect(load).not.toHaveBeenCalled();
    view.onShow?.();
    expect(load).not.toHaveBeenCalled();
    view.mount({} as HTMLElement, {} as never);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(inner.mount).toHaveBeenCalledTimes(1);
    view.dispose();
    expect(inner.dispose).toHaveBeenCalledTimes(1);
  });

  it("creates scene stores and cameras from documents", () => {
    const runtime = activateCanvasRuntime();
    const doc = {
      nodes: [createTextNode("a", 10, 20, "hello")],
      edges: [],
    };
    const store = runtime.controller.createSceneStore(doc);
    expect(store.getNode("a")?.x).toBe(10);
    expect(store.serialize().nodes).toHaveLength(1);

    const camera = runtime.controller.createCamera(800, 600);
    expect(camera.viewportWidth).toBe(800);
    expect(camera.viewportHeight).toBe(600);
    runtime.dispose();
  });

  it("tracks snapped guidelines and resets/disposes cleanly", () => {
    const runtime = activateCanvasRuntime();
    const other = createTextNode("a", 0, 0, "A");
    const dragged = createTextNode("b", 4, 20, "B");

    const snap = runtime.controller.snapDrag(dragged, [other, dragged], {
      gridSpacing: 20,
      scale: 1,
      snapToGrid: false,
      snapToObjects: true,
    });
    expect(snap.x).toBe(0);
    expect(snap.y).toBe(30);
    expect(snap.guidelines.length).toBeGreaterThan(0);

    const aligned = runtime.controller.computeGuidelines(dragged, [other, dragged]);
    expect(aligned.x).toBe(0);
    expect(runtime.getGuidelines().vertical).toBe(0);

    runtime.clearGuidelines();
    expect(runtime.getGuidelines()).toEqual(EMPTY_GUIDELINES);
    runtime.setGuidelines({ vertical: 12, horizontal: 8 });
    expect(runtime.getGuidelines()).toMatchObject({ vertical: 12, horizontal: 8 });
    runtime.reset();
    expect(runtime.getGuidelines()).toEqual(EMPTY_GUIDELINES);
    runtime.dispose();
    runtime.controller.setGuidelines({ vertical: 5, horizontal: 5 });
    expect(runtime.getGuidelines().vertical).toBeNull();
  });

  it("aligns a selection through the alignment seam", () => {
    const runtime = activateCanvasRuntime();
    const aligned = runtime.controller.alignSelection(
      [
        { id: "a", x: 0, y: 0, width: 100, height: 50 },
        { id: "b", x: 40, y: 80, width: 60, height: 50 },
      ],
      "left",
      20,
    );
    expect(aligned.map((node) => node.x)).toEqual([0, 0]);
    runtime.dispose();
  });

  it("resets/disposes interaction state and isolates the installed runtime owner", () => {
    const oldState = createCanvasFeatureState();
    oldState.dropRegistrations.set("leaf-1", {
      dom: {} as HTMLElement,
      handler: () => {},
    });
    oldState.clipboardTyped.set("canvas:nodes", {});
    oldState.activeCanvas = {};
    installCanvasFeatureState(oldState);
    expect(getCanvasFeatureState()).toBe(oldState);

    oldState.reset();
    expect(oldState.dropRegistrations.size).toBe(0);
    expect(oldState.clipboardTyped.size).toBe(0);
    expect(oldState.activeCanvas).toBeNull();

    oldState.dropRegistrations.set("leaf-2", {
      dom: {} as HTMLElement,
      handler: () => {},
    });
    oldState.dispose();
    expect(oldState.dropRegistrations.size).toBe(0);

    installCanvasFeatureState(null);
    expect(getCanvasFeatureState()).toBeNull();
    const nextState = createCanvasFeatureState();
    installCanvasFeatureState(nextState);
    expect(getCanvasFeatureState()).toBe(nextState);
    installCanvasFeatureState(null);
    expect(getCanvasFeatureState()).toBeNull();
  });
});
