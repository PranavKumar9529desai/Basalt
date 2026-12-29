import { describe, expect, it, vi } from "vitest";
import type { SceneSnapshot } from "./lib/scene";
import {
  activateDrawingRuntime,
  createDrawingFeatureState,
  createDrawingViewDescriptor,
  DEFAULT_DRAWING_IDLE_SHED_MS,
  DRAWING_VIEW_DESCRIPTOR_META,
  drawingRuntimeDescriptor,
  installDrawingFeatureState,
  type DrawingRuntimeController,
} from "./runtime";
import { getDrawingFeatureState } from "./lib/drawingFeatureState";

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

  it("describes the native drawing view with a lazy view factory", async () => {
    expect(DRAWING_VIEW_DESCRIPTOR_META).toMatchObject({
      type: "drawing",
      glyph: "excalidraw",
      name: "Drawing",
      placement: "both",
      dataMode: "text",
      canRename: true,
      idleShedMs: DEFAULT_DRAWING_IDLE_SHED_MS,
    });
    expect(DEFAULT_DRAWING_IDLE_SHED_MS).toBeGreaterThan(0);
    expect(DRAWING_VIEW_DESCRIPTOR_META.extensions).toEqual([
      ".excalidraw.md",
      ".drawing.md",
      ".excalidraw",
    ]);
    const inner = {
      type: "drawing",
      mount: () => {},
      dispose: () => {},
    };
    const { createLazyBasaltView } = await import("../../app-shell/lazyView");
    const load = vi.fn(async () => inner);
    const descriptor = createDrawingViewDescriptor((_ctx) =>
      createLazyBasaltView("drawing", load),
    );
    expect(descriptor).toMatchObject(DRAWING_VIEW_DESCRIPTOR_META);
    const view = descriptor.createView!({} as never);
    expect(view.type).toBe("drawing");
    expect(load).not.toHaveBeenCalled();
    view.mount({} as HTMLElement, {} as never);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    view.onShow?.();
    view.dispose();
  });

  it("resets/disposes drawing interaction state and isolates the installed owner", () => {
    const oldState = createDrawingFeatureState();
    oldState.activeDrawing = { id: "old" } as never;
    oldState.librariesSeeded = true;
    oldState.activeSvgExports = 2;
    oldState.svgExportWaiters.push(() => {});
    oldState.colorMapper.mapColor("#ff0000");
    oldState.mappingState.setActive(true);
    installDrawingFeatureState(oldState);
    expect(getDrawingFeatureState()).toBe(oldState);

    oldState.reset();
    expect(oldState.activeDrawing).toBeNull();
    expect(oldState.librariesSeeded).toBe(false);
    expect(oldState.activeSvgExports).toBe(0);
    expect(oldState.svgExportWaiters).toEqual([]);
    expect(oldState.mappingState.decision(true, false)).toBe(false);

    oldState.activeDrawing = { id: "disposed" } as never;
    oldState.dispose();
    expect(oldState.activeDrawing).toBeNull();

    installDrawingFeatureState(null);
    expect(getDrawingFeatureState()).toBeNull();
    const nextState = createDrawingFeatureState();
    installDrawingFeatureState(nextState);
    expect(getDrawingFeatureState()).toBe(nextState);
    expect(nextState.activeDrawing).toBeNull();
    expect(nextState.librariesSeeded).toBe(false);
    installDrawingFeatureState(null);
    expect(getDrawingFeatureState()).toBeNull();
    installDrawingFeatureState(createDrawingFeatureState());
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
