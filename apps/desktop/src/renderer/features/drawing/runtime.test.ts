import { describe, expect, it } from "vitest";
import type { SceneSnapshot } from "./lib/scene";
import {
  activateDrawingRuntime,
  drawingRuntimeDescriptor,
  type DrawingRuntimeController,
} from "./runtime";

function snapshot(elements: SceneSnapshot["elements"] = []): SceneSnapshot {
  return {
    elements,
    appState: { gridSize: 20, viewBackgroundColor: "transparent" },
    files: {},
  };
}

type ActiveDrawing = Parameters<DrawingRuntimeController["setActiveDrawing"]>[0];

describe("drawing runtime activation", () => {
  it("exposes descriptor metadata and pure scene/color helpers", () => {
    expect(drawingRuntimeDescriptor).toMatchObject({ id: "drawing", name: "drawing" });
    expect(drawingRuntimeDescriptor.activate).toBe(activateDrawingRuntime);
    const runtime = activateDrawingRuntime();
    expect(runtime.id).toBe("drawing");
    expect(runtime.getSnapshot()).toEqual({ sceneSnapshot: null, active: false });
    expect(runtime.controller.makeEmptySceneJson()).toContain('"version":2');
    expect(runtime.controller.mapColorForDarkCanvas("#ff0000")).toBe("#ff9090");
    expect(runtime.controller.mapColorForDarkCanvas("transparent")).toBeNull();
    expect(runtime.controller.darkModePreInvert("#0d0e12")).toMatch(/^#[0-9a-f]{6}$/);
    runtime.dispose();
  });

  it("tracks scene dirty edits and ignores camera-only changes", () => {
    const runtime = activateDrawingRuntime();
    const element = {
      id: "e1",
      type: "rectangle",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      version: 1,
      versionNonce: 1,
    };
    expect(runtime.observeScene(snapshot([element]))).toBe(true);
    expect(runtime.observeScene(snapshot([element]))).toBe(false);
    expect(
      runtime.observeScene({
        ...snapshot([element]),
        appState: { gridSize: 20, scrollX: 99 },
      }),
    ).toBe(false);
    expect(
      runtime.observeScene(snapshot([{ ...element, version: 2 }])),
    ).toBe(true);
    expect(runtime.controller.isSceneDirty(snapshot(), snapshot())).toBe(false);
    runtime.dispose();
  });

  it("gates dark mapping, supports async suspension, and fences dispose", async () => {
    const runtime = activateDrawingRuntime();
    expect(runtime.controller.mappingDecision(true, false)).toBe(false);
    runtime.setDarkCanvasMapping(true);
    expect(runtime.controller.mappingDecision(true, false)).toBe(true);
    expect(runtime.controller.mappingDecision(false, false)).toBe(false);
    runtime.controller.withDarkCanvasMappingSuspended(() => {
      expect(runtime.controller.mappingDecision(true, false)).toBe(false);
    });
    expect(runtime.controller.mappingDecision(true, false)).toBe(true);

    await runtime.controller.withDarkCanvasMappingSuspended(
      () =>
        new Promise<void>((resolve) => {
          expect(runtime.controller.mappingDecision(true, false)).toBe(false);
          resolve();
        }),
    );
    expect(runtime.controller.mappingDecision(true, false)).toBe(true);

    const api = { id: "drawing-api" } as unknown as ActiveDrawing;
    runtime.controller.setActiveDrawing(api);
    expect(runtime.controller.getActiveDrawing()).toBe(api);

    runtime.reset();
    expect(runtime.getSnapshot().sceneSnapshot).toBeNull();
    expect(runtime.getSnapshot().active).toBe(false);
    expect(runtime.controller.getActiveDrawing()).toBeNull();

    runtime.setDarkCanvasMapping(true);
    runtime.dispose();
    runtime.setDarkCanvasMapping(true);
    expect(runtime.controller.mappingDecision(true, false)).toBe(false);
    expect(runtime.controller.observeScene(snapshot())).toBe(false);
  });
});
