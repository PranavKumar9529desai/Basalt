import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  resetBoundedSetting,
  showZoomIndicator,
  stepBoundedSetting,
  ZOOM_BOUNDS,
} from "../../features/settings";

export function stepAppZoom(delta: number): number {
  const next = stepBoundedSetting("zoomLevel", delta, ZOOM_BOUNDS);
  showZoomIndicator(`${next}%`);
  return next;
}

export function resetAppZoom(): number {
  const next = resetBoundedSetting("zoomLevel", ZOOM_BOUNDS);
  showZoomIndicator(`${next}%`);
  return next;
}

export function resetEditorFontSize(): number {
  const next = resetBoundedSetting("editorFontSize", EDITOR_FONT_SIZE_BOUNDS);
  showZoomIndicator(`${next}px`);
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
