// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import { installViewServices, type ViewServices } from "@workspace/views/contracts";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  useSettingsModalStore,
  useSettingsStore,
  ZOOM_BOUNDS,
} from "../../features/settings";
import {
  resetAppZoom,
  resetEditorFontSize,
  stepAppZoom,
  viewZoomCommandDeclarations,
} from "./viewZoomCommands";

describe("viewZoomCommands", () => {
  const originalValues = useSettingsStore.getState().values;

  beforeEach(() => {
    installViewServices({
      endpoints: {
        queries: { set_setting: vi.fn(async () => ({ ok: true, value: undefined })) },
      },
    } as unknown as ViewServices);
    useSettingsStore.setState({
      values: { ...originalValues, zoomLevel: 100, editorFontSize: 16 },
    });
    useSettingsModalStore.setState({
      zoomIndicator: { label: null, visible: false },
    });
  });

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
    useSettingsModalStore.setState({
      zoomIndicator: { label: null, visible: false },
    });
  });

  it("steps app zoom by 10% and clamps to [50, 200]", () => {
    expect(stepAppZoom(10)).toBe(110);
    expect(useSettingsStore.getState().values.zoomLevel).toBe(110);
    expect(useSettingsModalStore.getState().zoomIndicator).toEqual({
      label: "110%",
      visible: true,
    });

    useSettingsStore.setState({
      values: { ...originalValues, zoomLevel: ZOOM_BOUNDS.max },
    });
    expect(stepAppZoom(10)).toBe(ZOOM_BOUNDS.max);

    useSettingsStore.setState({
      values: { ...originalValues, zoomLevel: ZOOM_BOUNDS.min },
    });
    expect(stepAppZoom(-10)).toBe(ZOOM_BOUNDS.min);
  });

  it("resets app zoom and editor font size to defaults", () => {
    useSettingsStore.setState({
      values: { ...originalValues, zoomLevel: 140, editorFontSize: 22 },
    });
    expect(resetAppZoom()).toBe(ZOOM_BOUNDS.default);
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
    expect(useSettingsModalStore.getState().zoomIndicator).toEqual({
      label: "100%",
      visible: true,
    });

    expect(resetEditorFontSize()).toBe(EDITOR_FONT_SIZE_BOUNDS.default);
    expect(useSettingsStore.getState().values.editorFontSize).toBe(16);
    expect(useSettingsModalStore.getState().zoomIndicator).toEqual({
      label: "16px",
      visible: true,
    });
  });

  it("declares zoom commands with bypassIsolation and expected hotkeys", () => {
    const declarations = viewZoomCommandDeclarations();
    const byId = new Map(declarations.map((d) => [d.id, d]));

    expect(byId.get("view:zoom-in")?.defaultKeybinding).toBe("CmdOrCtrl++");
    expect(byId.get("view:zoom-in")?.repeatable).toBe(true);
    expect(byId.get("view:zoom-in")?.bypassIsolation).toBe(true);
    expect(byId.get("view:zoom-out")?.defaultKeybinding).toBe("CmdOrCtrl+-");
    expect(byId.get("view:zoom-out")?.repeatable).toBe(true);
    expect(byId.get("view:zoom-out")?.bypassIsolation).toBe(true);
    expect(byId.get("view:zoom-reset")?.defaultKeybinding).toBe("CmdOrCtrl+0");
    expect(byId.get("view:zoom-reset")?.bypassIsolation).toBe(true);
    expect(byId.get("view:reset-editor-font")).toBeDefined();

    byId.get("view:zoom-in")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(110);
    byId.get("view:zoom-out")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
    byId.get("view:zoom-in")?.action();
    byId.get("view:zoom-reset")?.action();
    expect(useSettingsStore.getState().values.zoomLevel).toBe(100);
  });

  it("executes bypassIsolation bindings even inside an isolated modal scope", () => {
    const commands = createCommandService();
    const keybindingService = createKeybindingService({ commands });
    const action = vi.fn();
    keybindingService.register({
      key: "Ctrl+=",
      action: "test:zoom-in",
      bypassIsolation: true,
    });
    const act = keybindingService.registerAction("test:zoom-in", action);
    const modalScope = keybindingService.pushScope(undefined, "SettingsModal", true);

    try {
      const event = new KeyboardEvent("keydown", {
        key: "=",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      expect(keybindingService.handleKeydown(event)).toBe(true);
      expect(action).toHaveBeenCalledTimes(1);
    } finally {
      keybindingService.popScope(modalScope);
      keybindingService.unregister("Ctrl+=");
      act.dispose();
    }
  });
});
