// Canvas scene — the single surface CanvasView (and tests) cross to drive
// the whole canvas. The scene owns every behavior behind narrow verbs;
// CanvasView binds ReactFlow to it and renders.
//
// The design (ADR-028 canvas): one mutation funnel (`SceneCore`) internalizes
// the refs-mirror-state invariant and the save policy; the ReactFlow delta
// pipeline (snap → apply → dims → save mode) is part of the scene; node-kind
// construction delegates to the kind registry (lib/nodeKinds.ts).

import type {
  Edge,
  EdgeChange,
  NodeChange,
  ReactFlowInstance,
  XYPosition,
} from "@xyflow/react";
import type { RefObject } from "react";
import type { CanvasXYNode } from "./mapper";
import type { GuidelinesState } from "./guidelines";
import type { GhostHandlers } from "./connections";
import type { NodeCreators } from "./createNodes";
import type { CanvasClipboard } from "./clipboard";
import type { CanvasNodeType } from "./nodeKinds";

/** Save classification per verb:
 *  - "now": structural commits (add/remove/connect/group) — persisted
 *    immediately.
 *  - "debounced": in-place edits (text, url, resize-in-progress) — flushed
 *    by the document authority's autosave window.
 *  - "none": transient gesture state (ghost cards) — never persisted.
 */
export type SaveMode = "now" | "debounced" | "none";

/** Stable core the lib factories (createGhostHandlers, createNodeCreators,
 *  the clipboard factory) drive the scene through. Every method reads the
 *  current scene refs — callers never hold stale state. */
export interface SceneCore {
  reactFlowInstance: ReactFlowInstance;
  addNode(
    kind: CanvasNodeType,
    at?: XYPosition,
    opts?: Record<string, unknown>,
  ): void;
  addNodes(nodes: CanvasXYNode[], edges?: Edge[]): void;
  /** Replace the whole scene in memory. NO save — benchmark-only reset
   *  verb: interaction reps restore the fixture baseline before each
   *  measured rep so samples never accumulate. */
  resetNodes(nodes: CanvasXYNode[], edges?: Edge[]): void;
  addEdges(edges: Edge[]): void;
  removeNodes(ids: Iterable<string>): void;
  /** Insert transient gesture state (ghost card + ghost edge). No save. */
  addTransient(nodes: CanvasXYNode[], edges?: Edge[]): void;
  /** Ghost-card endgame: swap the transient ghost card + ghost edges for
   *  real nodes/edges. Owns "ghost-" prefix + guideline-clearing invariants. */
  commitGhost(replacement: { nodes: CanvasXYNode[]; edges: Edge[] }): void;
  /** Dismiss ghost card + ghost edges + guidelines. NO save. */
  clearGhost(): void;
  updateNodeData(id: string, patch: Record<string, unknown>): void;
  deleteSelection(): void;
  groupSelection(): void;
  saveNow(): void;
  /** Disk changed under unsaved edits; banner + resolvers live in the view. */
  readonly hasConflict: boolean;
  resolveConflictKeepMine(): void;
  resolveConflictReload(): Promise<void>;
}

/** The full scene a canvas leaf renders against. Methods are stable
 *  useCallback identities; only the read fields (nodes/edges/guidelines)
 *  change per render — ReactFlow gets no prop churn. */
export interface CanvasScene extends SceneCore {
  readonly nodes: CanvasXYNode[];
  readonly edges: Edge[];
  readonly guidelines: GuidelinesState;
  readonly selection: ReadonlySet<string>;
  containerRef: RefObject<HTMLDivElement | null>;

  // ReactFlow delta pipeline
  onNodesChange(changes: NodeChange[]): void;
  onEdgesChange(changes: EdgeChange[]): void;

  // Composed factories, identity-stable
  readonly connect: GhostHandlers;
  readonly creators: NodeCreators;
  readonly clipboard: CanvasClipboard;

  selectionCount(): number;
}

export type { RefObject };
