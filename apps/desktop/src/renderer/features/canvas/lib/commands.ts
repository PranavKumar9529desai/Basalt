import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { CanvasScene } from "./scene";
import { getCanvasFeatureState } from "./canvasFeatureState";

export interface CanvasCommandHandle {
  groupSelection: () => void;
  deleteSelection: () => void;
  selectionCount: () => number;
  scene: CanvasScene;
  openNotePicker: () => void;
  openAssetPicker: () => void;
}

function activeCanvas(): CanvasCommandHandle | null {
  return (getCanvasFeatureState()?.activeCanvas as CanvasCommandHandle | null) ?? null;
}

export function setActiveCanvas(h: CanvasCommandHandle | null): void {
  const state = getCanvasFeatureState();
  if (state) state.activeCanvas = h;
}

export function clearActiveCanvas(h: CanvasCommandHandle): void {
  const state = getCanvasFeatureState();
  if (state && state.activeCanvas === h) state.activeCanvas = null;
}

export function getActiveCanvas(): CanvasCommandHandle | null {
  return activeCanvas();
}

export function canvasCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("canvas:group-selection", {
      available: () => {
        const active = activeCanvas();
        return active !== null && active.selectionCount() >= 2;
      },
      action: () => {
        activeCanvas()?.groupSelection();
      },
    }),
    commandDeclaration("canvas:delete-selection", {
      available: () => {
        const active = activeCanvas();
        return active !== null && active.selectionCount() > 0;
      },
      action: () => {
        activeCanvas()?.deleteSelection();
      },
    }),
    commandDeclaration("canvas:open-note-picker", {
      available: () => activeCanvas() !== null,
      action: () => activeCanvas()?.openNotePicker(),
    }),
    commandDeclaration("canvas:open-asset-picker", {
      available: () => activeCanvas() !== null,
      action: () => activeCanvas()?.openAssetPicker(),
    }),
  ];
}
