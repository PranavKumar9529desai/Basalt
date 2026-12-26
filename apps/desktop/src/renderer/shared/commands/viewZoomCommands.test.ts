// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  ZOOM_BOUNDS,
} from "../../features/settings/runtime";
import { getHostPresentation } from "../app/hostPresentation";
import {
  clearTestWorkspace,
  resetTestWorkspace,
} from "./testUtils";
import {
  resetAppZoom,
  resetEditorFontSize,
  stepAppZoom,
  viewZoomCommandDeclarations,
} from "./viewZoomCommands";

function settingsData() {
  return getHostPresentation().settingsData;
}
function settingsModal() {
  return getHostPresentation().settingsModal;
}

describe("viewZoomCommands", () => {
  beforeEach(() => {
    resetTestWorkspace();
    settingsData().set("zoomLevel", 100);
    settingsData().set("editorFontSize", 16);
    settingsModal().setState({
      zoomIndicator: { label: null, visible: false },
    });
  });

  afterEach(() => {
    clearTestWorkspace();
  });

  it("steps app zoom by 10% and clamps to [50, 200]", () => {
    expect(stepAppZoom(10)).toBe(110);
    expect(settingsData().getSnapshot().zoomLevel).toBe(110);
    expect(settingsModal().getState().zoomIndicator).toEqual({
      label: "110%",
      visible: true,
    });

    settingsData().set("zoomLevel", ZOOM_BOUNDS.max);
    expect(stepAppZoom(10)).toBe(ZOOM_BOUNDS.max);

    settingsData().set("zoomLevel", ZOOM_BOUNDS.min);
    expect(stepAppZoom(-10)).toBe(ZOOM_BOUNDS.min);
  });

  it("resets app zoom and editor font size to defaults", () => {
    settingsData().set("zoomLevel", 140);
    settingsData().set("editorFontSize", 22);
    expect(resetAppZoom()).toBe(ZOOM_BOUNDS.default);
    expect(settingsData().getSnapshot().zoomLevel).toBe(100);
    expect(settingsModal().getState().zoomIndicator).toEqual({
      label: "100%",
      visible: true,
    });

    expect(resetEditorFontSize()).toBe(EDITOR_FONT_SIZE_BOUNDS.default);
    expect(settingsData().getSnapshot().editorFontSize).toBe(16);
    expect(settingsModal().getState().zoomIndicator).toEqual({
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
    expect(settingsData().getSnapshot().zoomLevel).toBe(110);
    byId.get("view:zoom-out")?.action();
    expect(settingsData().getSnapshot().zoomLevel).toBe(100);
    byId.get("view:zoom-in")?.action();
    byId.get("view:zoom-reset")?.action();
    expect(settingsData().getSnapshot().zoomLevel).toBe(100);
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
