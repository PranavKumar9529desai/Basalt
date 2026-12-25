import {
  createCanvasBezier,
  resolveCanvasNodeSize,
  withCanvasRoutingObstacles,
} from "./bezier";
import { resolveCanvasColor } from "./colors";
import { classifyFileType } from "./fileType";
import {
  EMPTY_GUIDELINES,
  getSmartGuidelines,
  type GuidelinesState,
} from "./guidelines";
import {
  applySnapChanges,
  shouldTriggerSave,
  syncDimensions,
  withExplicitSize,
  type SnapResult,
} from "./nodeChanges";
import {
  CANVAS_ROUTING_CLEARANCE,
  findCanvasRoute,
  type CanvasNodeObstacle,
} from "./route";

type CanvasXYNode = Parameters<typeof getSmartGuidelines>[0];
type CanvasEdge = Parameters<typeof withCanvasRoutingObstacles>[1][number];
type CanvasNodeChange = Parameters<typeof applySnapChanges>[0][number];
type CanvasEdgeAnchor = Parameters<typeof createCanvasBezier>[0];

export interface CanvasRuntimeOptions {
  guidelines?: GuidelinesState;
}

export interface CanvasRuntimeSnapshot {
  readonly guidelines: GuidelinesState;
}

/**
 * Vault-scoped pure canvas interaction controller: snapping guidelines,
 * route/bezier geometry, node sizing and save-trigger predicates. ReactFlow
 * rendering, node-kind registration, and host IO stay outside this module.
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

  computeGuidelines(
    draggedNode: CanvasXYNode,
    nodes: CanvasXYNode[],
    threshold = 8,
  ) {
    return getSmartGuidelines(draggedNode, nodes, threshold);
  }

  applySnap(
    changes: CanvasNodeChange[],
    nodes: CanvasXYNode[],
  ): SnapResult {
    const result = applySnapChanges(changes, nodes);
    if (this.active) {
      this.guidelines = result.guidelines ?? { ...EMPTY_GUIDELINES };
    }
    return result;
  }

  findRoute(
    start: { x: number; y: number },
    end: { x: number; y: number },
    obstacles: CanvasNodeObstacle[],
  ) {
    return findCanvasRoute(start, end, obstacles);
  }

  createBezier(
    source: CanvasEdgeAnchor,
    target: CanvasEdgeAnchor,
    obstacles?: CanvasNodeObstacle[],
  ) {
    return createCanvasBezier(source, target, obstacles);
  }

  resolveNodeSize(node: CanvasXYNode) {
    return resolveCanvasNodeSize(node);
  }

  withRoutingObstacles(
    nodes: CanvasXYNode[],
    edges: CanvasEdge[],
  ): CanvasEdge[] {
    return withCanvasRoutingObstacles(nodes, edges);
  }

  withExplicitSize(
    node: CanvasXYNode,
    fallback?: { width: number; height: number },
  ): CanvasXYNode {
    return withExplicitSize(node, fallback);
  }

  syncDimensions(
    nodes: CanvasXYNode[],
    changes: CanvasNodeChange[],
  ): void {
    if (!this.active) return;
    syncDimensions(nodes, changes);
  }

  shouldTriggerSave(changes: CanvasNodeChange[]): boolean {
    return shouldTriggerSave(changes);
  }

  readonly routingClearance = CANVAS_ROUTING_CLEARANCE;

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
