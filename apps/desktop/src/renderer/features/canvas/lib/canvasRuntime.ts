import { CanvasCamera } from "../engine/camera";
import { nodeBBox, type BBox } from "../engine/geometry";
import { CanvasSceneStore } from "../engine/sceneStore";
import {
  computeDragSnap,
  computeSelectionAlignment,
  type SelectionMode,
  type SelectionNode,
} from "../engine/snapping";
import type { CanvasDocument, CanvasNode } from "../types";
import { resolveCanvasColor } from "./colors";
import { classifyFileType } from "./fileType";
import {
  EMPTY_GUIDELINES,
  guidelinesFromSnaps,
  type GuidelinesState,
} from "./guidelines";

export interface CanvasRuntimeOptions {
  guidelines?: GuidelinesState;
}

export interface CanvasRuntimeSnapshot {
  readonly guidelines: GuidelinesState;
}

export interface GuidelineAlignmentResult {
  x: number;
  y: number;
  verticalLine: number | null;
  horizontalLine: number | null;
  verticalLines: number[];
  horizontalLines: number[];
  guidelines: CanvasGuideline[];
}

export type CanvasGuideline = import("../engine/snapping").SnapGuideline;

/**
 * Vault-scoped pure canvas controller: guidelines, snapping, selection
 * alignment, node sizing math, and factory helpers. DOM rendering and host IO
 * stay outside this module.
 */
export class CanvasRuntimeController {
  private guidelines: GuidelinesState;
  private disposed = false;

  constructor(options: CanvasRuntimeOptions = {}) {
    this.guidelines = { ...EMPTY_GUIDELINES, ...options.guidelines };
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getSnapshot(): CanvasRuntimeSnapshot {
    return { guidelines: this.guidelines };
  }

  getGuidelines(): GuidelinesState {
    return this.guidelines;
  }

  setGuidelines(guidelines: GuidelinesState): void {
    if (!this.active) return;
    this.guidelines = { ...guidelines };
  }

  clearGuidelines(): void {
    if (!this.active) return;
    this.guidelines = { ...EMPTY_GUIDELINES };
  }

  classifyFileType(path: string): "image" | "audio" | "file" {
    return classifyFileType(path);
  }

  resolveCanvasColor(color?: string, fallback?: string): string {
    return resolveCanvasColor(color, fallback);
  }

  createSceneStore(doc?: CanvasDocument): CanvasSceneStore {
    const store = new CanvasSceneStore();
    if (doc) store.load(doc);
    return store;
  }

  createCamera(width = 0, height = 0): CanvasCamera {
    return new CanvasCamera(width, height);
  }

  computeGuidelines(
    draggedNode: CanvasNode,
    nodes: readonly CanvasNode[],
    threshold = 8,
  ): GuidelineAlignmentResult {
    const moving = nodeBBox(draggedNode);
    const candidates: BBox[] = nodes
      .filter((candidate) => candidate.id !== draggedNode.id)
      .map((candidate) => nodeBBox(candidate));
    const scale = 15 / Math.max(1, threshold);
    const snap = computeDragSnap({
      movingBBox: moving,
      candidates,
      scale,
      gridSpacing: 20,
      snapToObjects: true,
      snapToGrid: false,
    });
    const guidelines = [...snap.guidelines];
    const state = guidelinesFromSnaps(guidelines);
    if (this.active) this.guidelines = state;
    return {
      x: draggedNode.x + snap.dx,
      y: draggedNode.y + snap.dy,
      verticalLine: state.vertical,
      horizontalLine: state.horizontal,
      verticalLines: state.verticalLines ?? [],
      horizontalLines: state.horizontalLines ?? [],
      guidelines,
    };
  }

  snapDrag(
    draggedNode: CanvasNode,
    nodes: readonly CanvasNode[],
    options: {
      gridSpacing: number;
      scale: number;
      snapToGrid: boolean;
      snapToObjects: boolean;
    },
  ): { x: number; y: number; guidelines: CanvasGuideline[] } {
    const snap = computeDragSnap({
      movingBBox: nodeBBox(draggedNode),
      candidates: nodes
        .filter((candidate) => candidate.id !== draggedNode.id)
        .map((candidate) => nodeBBox(candidate)),
      ...options,
    });
    const guidelines = [...snap.guidelines];
    if (this.active) this.guidelines = guidelinesFromSnaps(guidelines);
    return {
      x: draggedNode.x + snap.dx,
      y: draggedNode.y + snap.dy,
      guidelines,
    };
  }

  alignSelection(
    nodes: readonly SelectionNode[],
    mode: SelectionMode,
    gridSpacing: number,
    bounds?: BBox,
  ): ReadonlyArray<SelectionNode> {
    return computeSelectionAlignment(nodes, mode, gridSpacing, bounds);
  }

  reset(): void {
    if (!this.active) return;
    this.guidelines = { ...EMPTY_GUIDELINES };
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.guidelines = { ...EMPTY_GUIDELINES };
  }
}

export function createCanvasRuntimeController(
  options?: CanvasRuntimeOptions,
): CanvasRuntimeController {
  return new CanvasRuntimeController(options);
}
