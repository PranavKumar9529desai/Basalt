import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import {
  getSetting,
  setSetting,
  showZoomIndicator,
} from "../../features/settings";

export const ZOOM_MIN = 50;
export const ZOOM_MAX = 200;
export const ZOOM_DEFAULT = 100;
export const ZOOM_KEYBOARD_STEP = 10;

function clampZoom(value: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(value)));
}

export function stepAppZoom(delta: number): number {
  const current = getSetting("zoomLevel");
  const next = clampZoom(current + delta);
  if (next !== current) {
    setSetting("zoomLevel", next);
  }
  showZoomIndicator(`${next}%`);
  return next;
}

export function resetAppZoom(): number {
  if (getSetting("zoomLevel") !== ZOOM_DEFAULT) {
    setSetting("zoomLevel", ZOOM_DEFAULT);
  }
  showZoomIndicator(`${ZOOM_DEFAULT}%`);
  return ZOOM_DEFAULT;
}

export function viewZoomCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("view:zoom-in", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl++",
      repeatable: true,
      action: () => {
        stepAppZoom(ZOOM_KEYBOARD_STEP);
      },
    }),
    commandDeclaration("view:zoom-out", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+-",
      repeatable: true,
      action: () => {
        stepAppZoom(-ZOOM_KEYBOARD_STEP);
      },
    }),
    commandDeclaration("view:zoom-reset", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+0",
      action: () => {
        resetAppZoom();
      },
    }),
  ];
}
