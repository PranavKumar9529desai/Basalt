/**
 * File-drop receiver for the drawing leaf (shared/file-dnd dispatch target).
 * Creates a rectangle + bound text card linked to the dropped note at the
 * camera center. Called at pointerup via lazy import so the drawing chunk
 * stays off the boot path.
 */
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { stemOf } from "@workspace/ui";
import { getActiveDrawing } from "./activeDrawing";
import { DRAWING_NOTE_LINK_PREFIX } from "../components/ExcalidrawWrapper";

/** Create a linked note card in the active drawing. False when no leaf is live. */
export function drawingFileDrop(notePath: string): boolean {
  const api = getActiveDrawing();
  if (!api) return false;
  const state = api.getAppState();
  const zoom = state.zoom?.value ?? 1;
  const width = typeof window === "undefined" ? 800 : window.innerWidth / zoom;
  const height =
    typeof window === "undefined" ? 600 : window.innerHeight / zoom;
  const x = -(state.scrollX ?? 0) + width / 2 - 100;
  const y = -(state.scrollY ?? 0) + height / 2 - 30;
  const title = stemOf(notePath) || notePath;
  const rectId = crypto.randomUUID();
  const textId = crypto.randomUUID();
  const link = `${DRAWING_NOTE_LINK_PREFIX}${notePath}`;
  const card = [
    {
      id: rectId,
      type: "rectangle",
      x,
      y,
      width: 200,
      height: 60,
      angle: 0,
      strokeColor: "#000000",
      backgroundColor: "transparent",
      boundElements: [{ type: "text", id: textId }],
      link,
    },
    {
      id: textId,
      type: "text",
      x,
      y,
      width: 200,
      height: 60,
      text: title,
      originalText: title,
      containerId: rectId,
      link,
    },
  ] as unknown as readonly ExcalidrawElement[];
  api.updateScene({ elements: [...api.getSceneElements(), ...card] });
  return true;
}
