// Canvas palette commands. The active CanvasView sets the handle on mount;
// commands no-op when no canvas is active. Registration is explicit (see
// app-shell/contributions.ts) so importing the feature barrel has no side effects.

import { commandService } from "@workspace/commands";
import type { CanvasScene } from "./scene";

export interface CanvasCommandHandle {
  groupSelection: () => void;
  deleteSelection: () => void;
  selectionCount: () => number;
  /** The live scene — drives palette commands and the benchmark spec. */
  scene: CanvasScene;
  /** Open the note or asset file picker for this canvas. */
  openNotePicker: () => void;
  openAssetPicker: () => void;
}

let active: CanvasCommandHandle | null = null;

export function setActiveCanvas(h: CanvasCommandHandle | null): void {
  active = h;
}

export function getActiveCanvas(): CanvasCommandHandle | null {
  return active;
}

let registered = false;

/**
 * Registers the canvas palette commands. Idempotent; called once from
 * `app-shell/contributions.ts`.
 */
export function registerCanvasCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "canvas:group-selection",
    () => {
      active?.groupSelection();
    },
    () => active !== null && active.selectionCount() >= 2,
  );

  commandService.registerCommand(
    "canvas:delete-selection",
    () => {
      active?.deleteSelection();
    },
    () => active !== null && active.selectionCount() > 0,
  );

  commandService.registerCommand(
    "canvas:open-note-picker",
    () => active?.openNotePicker(),
    () => active !== null,
  );

  commandService.registerCommand(
    "canvas:open-asset-picker",
    () => active?.openAssetPicker(),
    () => active !== null,
  );
}
