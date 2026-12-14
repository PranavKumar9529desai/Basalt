import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore, useZoomIndicatorStore } from "../../features/settings";
import {
  resetAppZoom,
  stepAppZoom,
  viewZoomCommandDeclarations,
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
} from "./viewZoomCommands";

describe("viewZoomCommands", () => {
  const originalValues = useSettingsStore.getState().values;

  beforeEach(() => {
    useSettingsStore.setState({ values: { ...originalValues, zoomLevel: 100 } });
    useZoomIndicatorStore.setState({ label: null, visible: false });
  });

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
    useZoomIndicatorStore.setState({ label: null, visible: false });
  });

  it("steps app zoom by 10% and clamps to [50, 200]", () => {
    expect(stepAppZoom(10)).toBe(110);
    expect(useSettingsStore.getState().values.zoomLevel).toBe(110);
    expect(useZoomIndicatorStore.getState()).toEqual({ label: "110%", visible: true });

    useSettingsStore.setState({ values: { ...originalValues, zoomLevel: ZOOM_MAX } });
    expect(stepAppZoom(10)).toBe(ZOOM_MAX);

    useSettingsStore.setState({ values: { ...originalValues, zoomLevel: ZOOM_MIN } });
    expect(stepAppZoom(-10)).toBe(ZOOM_MIN);
  });

  it("resets app zoom to 100%", () => {
    useSettingsStore.setState({ values: { ...originalValues, zoomLevel: 140 } });
    expect(resetAppZoom()).toBe(ZOOM_DEFAULT);
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
    expect(useZoomIndicatorStore.getState()).toEqual({ label: "100%", visible: true });
  });

  it("declares view:zoom-in, view:zoom-out, and view:zoom-reset with expected hotkeys", () => {
    const declarations = viewZoomCommandDeclarations();
    const byId = new Map(declarations.map((d) => [d.id, d]));

    expect(byId.get("view:zoom-in")?.defaultKeybinding).toBe("CmdOrCtrl++");
    expect(byId.get("view:zoom-in")?.repeatable).toBe(true);
    expect(byId.get("view:zoom-out")?.defaultKeybinding).toBe("CmdOrCtrl+-");
    expect(byId.get("view:zoom-out")?.repeatable).toBe(true);
    expect(byId.get("view:zoom-reset")?.defaultKeybinding).toBe("CmdOrCtrl+0");

    byId.get("view:zoom-in")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(110);
    byId.get("view:zoom-out")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
    byId.get("view:zoom-in")?.action();
    byId.get("view:zoom-reset")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
  });
});
