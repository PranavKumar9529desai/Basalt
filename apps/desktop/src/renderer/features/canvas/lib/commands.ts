import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { CanvasScene } from "./scene";

export interface CanvasCommandHandle {
  groupSelection: () => void;
  deleteSelection: () => void;
  selectionCount: () => number;
  scene: CanvasScene;
  openNotePicker: () => void;
  openAssetPicker: () => void;
}

let active: CanvasCommandHandle | null = null;

export function setActiveCanvas(h: CanvasCommandHandle | null): void {
  active = h;
}

export function clearActiveCanvas(h: CanvasCommandHandle): void {
  if (active === h) active = null;
}

export function getActiveCanvas(): CanvasCommandHandle | null {
  return active;
}

export function canvasCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("canvas:group-selection", {
      available: () => active !== null && active.selectionCount() >= 2,
      action: () => {
        active?.groupSelection();
      },
    }),
    commandDeclaration("canvas:delete-selection", {
      available: () => active !== null && active.selectionCount() > 0,
      action: () => {
        active?.deleteSelection();
      },
    }),
    commandDeclaration("canvas:open-note-picker", {
      available: () => active !== null,
      action: () => active?.openNotePicker(),
    }),
    commandDeclaration("canvas:open-asset-picker", {
      available: () => active !== null,
      action: () => active?.openAssetPicker(),
    }),
  ];
}
