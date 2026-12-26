import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  ZOOM_BOUNDS,
} from "../../features/settings/runtime";
import {
  getHostPresentation,
  type HostPresentation,
} from "../app/hostPresentation";

type ZoomHost = Pick<HostPresentation, "settingsData" | "settingsModal">;

export function stepAppZoom(
  delta: number,
  host: ZoomHost = getHostPresentation(),
): number {
  const next = host.settingsData.stepBounded("zoomLevel", delta, ZOOM_BOUNDS);
  host.settingsModal.showZoomIndicator(`${next}%`);
  return next;
}

export function resetAppZoom(host: ZoomHost = getHostPresentation()): number {
  const next = host.settingsData.resetBounded("zoomLevel", ZOOM_BOUNDS);
  host.settingsModal.showZoomIndicator(`${next}%`);
  return next;
}

export function resetEditorFontSize(
  host: ZoomHost = getHostPresentation(),
): number {
  const next = host.settingsData.resetBounded(
    "editorFontSize",
    EDITOR_FONT_SIZE_BOUNDS,
  );
  host.settingsModal.showZoomIndicator(`${next}px`);
  return next;
}

export function viewZoomCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("view:zoom-in", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl++",
      repeatable: true,
      bypassIsolation: true,
      action: () => {
        stepAppZoom(ZOOM_BOUNDS.keyboardStep);
      },
    }),
    commandDeclaration("view:zoom-out", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+-",
      repeatable: true,
      bypassIsolation: true,
      action: () => {
        stepAppZoom(-ZOOM_BOUNDS.keyboardStep);
      },
    }),
    commandDeclaration("view:zoom-reset", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+0",
      bypassIsolation: true,
      action: () => {
        resetAppZoom();
      },
    }),
    commandDeclaration("view:reset-editor-font", {
      available: () => true,
      action: () => {
        resetEditorFontSize();
      },
    }),
  ];
}
