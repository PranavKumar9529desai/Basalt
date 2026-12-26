import { describe, expect, it } from "vitest";
import {
  activateCanvasRuntime,
  canvasRuntimeDescriptor,
  createCanvasFeatureState,
  installCanvasFeatureState,
  type CanvasRuntimeController,
} from "./runtime";
import { getCanvasFeatureState } from "./lib/canvasFeatureState";

type CanvasNode = Parameters<CanvasRuntimeController["computeGuidelines"]>[0];
type CanvasChange = Parameters<CanvasRuntimeController["applySnap"]>[0][number];

function node(id: string, x: number, y: number): CanvasNode {
  return {
    id,
    type: "canvasText",
    position: { x, y },
    width: 100,
    height: 100,
    initialWidth: 100,
    initialHeight: 100,
    style: { width: 100, height: 100 },
    data: { text: id },
  } as unknown as CanvasNode;
}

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

  it("tracks snapping guidelines and resets/disposes cleanly", () => {
    const runtime = activateCanvasRuntime();
    const other = node("a", 0, 0);
    const dragged = node("b", 4, 20);
    const change = {
      type: "position",
      id: "b",
      dragging: true,
      position: { x: 4, y: 20 },
    } as unknown as CanvasChange;

    const result = runtime.controller.applySnap([change], [other, dragged]);
    expect(result.hasSnapChange).toBe(true);
    expect(result.nextChanges[0]).toMatchObject({
      position: { x: 0, y: 20 },
    });
    expect(runtime.getGuidelines().vertical).toBe(0);
    expect(runtime.getGuidelines().verticalLines).toEqual([0, 50, 100]);

    runtime.clearGuidelines();
    expect(runtime.getGuidelines().vertical).toBeNull();
    runtime.setGuidelines({ vertical: 12, horizontal: 8 });
    runtime.reset();
    expect(runtime.getGuidelines()).toEqual({
      vertical: null,
      horizontal: null,
      verticalLines: [],
      horizontalLines: [],
    });
    runtime.dispose();
  });

  it("resets/disposes interaction state and isolates the installed runtime owner", () => {
    const oldState = createCanvasFeatureState();
    oldState.dropRegistrations.set("leaf-1", {
      dom: {} as HTMLElement,
      handler: () => {},
    });
    oldState.clipboardTyped.set("canvas:nodes", {});
    oldState.extraNodeKinds.push({});
    oldState.activeCanvas = {};
    oldState.nodeTypesCache = {};
    installCanvasFeatureState(oldState);
    expect(getCanvasFeatureState()).toBe(oldState);

    oldState.reset();
    expect(oldState.dropRegistrations.size).toBe(0);
    expect(oldState.clipboardTyped.size).toBe(0);
    expect(oldState.extraNodeKinds).toEqual([]);
    expect(oldState.activeCanvas).toBeNull();
    expect(oldState.nodeTypesCache).toBeNull();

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
    expect(nextState.dropRegistrations.size).toBe(0);
    installCanvasFeatureState(null);
    expect(getCanvasFeatureState()).toBeNull();
    installCanvasFeatureState(createCanvasFeatureState());
  });

  it("computes routes, bezier paths, sizes, and save predicates", () => {
    const runtime = activateCanvasRuntime();
    const source = node("source", 0, 0);
    const route = runtime.controller.findRoute(
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      [{ id: "block", x: 150, y: -50, width: 100, height: 100 }],
    );
    expect(route?.at(0)).toEqual({ x: 0, y: 0 });
    expect(route?.at(-1)).toEqual({ x: 400, y: 0 });

    const bezier = runtime.controller.createBezier(
      { id: "source", point: { x: 100, y: 50 }, side: "right" },
      { id: "target", point: { x: 400, y: 50 }, side: "left" },
    );
    expect(bezier.path.startsWith("M100,50")).toBe(true);
    expect(runtime.controller.resolveNodeSize(source)).toEqual({ width: 100, height: 100 });
    expect(runtime.controller.withExplicitSize(node("c", 0, 0)).measured).toEqual({
      width: 100,
      height: 100,
    });

    expect(
      runtime.controller.shouldTriggerSave([
        { type: "select", id: "source", selected: true } as unknown as CanvasChange,
      ]),
    ).toBe(false);
    expect(
      runtime.controller.shouldTriggerSave([
        {
          type: "position",
          id: "source",
          dragging: false,
          position: { x: 5, y: 5 },
        } as unknown as CanvasChange,
      ]),
    ).toBe(true);

    runtime.dispose();
    runtime.controller.setGuidelines({ vertical: 5, horizontal: 5 });
    expect(runtime.getGuidelines().vertical).toBeNull();
  });
});
