/**
 * Active drawing latch — mirrors features/canvas/lib/commands.ts
 * (setActiveCanvas/getActiveCanvas): the mounted DrawingView registers its
 * Excalidraw imperative API here; the benchmark spec polls it. Palette
 * commands are the canvas feature's job; drawings have none, so this module
 * stays a plain latch.
 */
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

let api: ExcalidrawImperativeAPI | null = null;

export function setActiveDrawing(a: ExcalidrawImperativeAPI | null): void {
  api = a;
}

export function clearActiveDrawing(a: ExcalidrawImperativeAPI): void {
  if (api === a) api = null;
}

export function getActiveDrawing(): ExcalidrawImperativeAPI | null {
  return api;
}
