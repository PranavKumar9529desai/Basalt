import { type Node, type Edge, MarkerType } from "@xyflow/react";
import type { CanvasDocument, CanvasNode, CanvasEdge, Side } from "../types";
import { resolveCanvasColor } from "./colors";
import { kindByDocumentType, kindByNodeType } from "./nodeKinds";
import { withExplicitSize } from "./nodeChanges";

export type CanvasXYNode = Node<
  Record<string, any>,
  | "canvasText"
  | "canvasFile"
  | "canvasLink"
  | "canvasGroup"
  | "canvasGhost"
  | "canvasUnknown"
>;

/** JSON Canvas document → XYFlow nodes/edges. Node conversion delegates to
 *  the kind registry (lib/nodeKinds) — one registration point instead of the
 *  former duplicated switch. Unknown document types are preserved verbatim as
 *  `canvasUnknown` nodes (data.raw round-trips on save) — never thrown or
 *  silently mapped to empty text. */
export function mapToXYFlow(doc: CanvasDocument): {
  nodes: CanvasXYNode[];
  edges: Edge[];
} {
  const xyNodes: CanvasXYNode[] = (doc.nodes ?? [])
    .map((node): CanvasXYNode => {
      const kind = kindByDocumentType(node.type);
      if (!kind) {
        console.warn(
          `Canvas: unknown node type "${node.type}" — preserved verbatim`,
        );
        return {
          id: node.id,
          type: "canvasUnknown",
          position: { x: node.x, y: node.y },
          width: node.width,
          height: node.height,
          initialWidth: node.width,
          initialHeight: node.height,
          style: { width: node.width, height: node.height, zIndex: 1 },
          data: { raw: node },
        };
      }
      return kind.toXYFlow(node);
    })
    .map((n) => withExplicitSize(n));

  const xyEdges: Edge[] = (doc.edges ?? []).map((edge) => {
    const toEnd = edge.toEnd ?? "arrow";
    const strokeColor = resolveCanvasColor(
      edge.color,
      "var(--sat-accent-primary, #6366f1)",
    );
    return {
      id: edge.id,
      source: edge.fromNode,
      sourceHandle: edge.fromSide ?? "right",
      target: edge.toNode,
      targetHandle: edge.toSide ?? "left",
      label: edge.label,
      type: "bezier",
      markerEnd:
        toEnd === "arrow"
          ? {
              type: MarkerType.ArrowClosed,
              color: strokeColor,
            }
          : undefined,
      data: { color: edge.color },
      style: { stroke: strokeColor, strokeWidth: 2 },
    };
  });

  return { nodes: xyNodes, edges: xyEdges };
}

/** XYFlow nodes/edges → JSON Canvas document. Ghost nodes and ghost edges are
 *  stripped (transient gesture state, never persisted). Known node types
 *  delegate to their kind's toDocument arm; `canvasUnknown` nodes round-trip
 *  their original document node verbatim. */
export function mapToCanvasDocument(
  nodes: CanvasXYNode[],
  edges: Edge[],
): CanvasDocument {
  const realNodes = nodes.filter(
    (n) => n.type !== "canvasGhost" && !n.id.startsWith("ghost-"),
  );
  const realEdges = edges.filter(
    (e) =>
      !e.id.startsWith("ghost-") &&
      realNodes.some((n) => n.id === e.source) &&
      realNodes.some((n) => n.id === e.target),
  );

  const canvasNodes: CanvasNode[] = realNodes.map((n) => {
    const kind = kindByNodeType(n.type);
    if (kind) return kind.toDocument(n);
    // Unknown-kind slot: `data.raw` holds the original document node.
    const raw = n.data?.raw;
    if (raw && typeof raw === "object") return raw as CanvasNode;
    // Defensive tail — unreachable for registered kinds + canvasUnknown.
    return {
      id: n.id,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      color: undefined,
      type: "text",
      text: "",
    } as CanvasNode;
  });

  const canvasEdges: CanvasEdge[] = realEdges.map((e) => {
    return {
      id: e.id,
      fromNode: e.source,
      fromSide: e.sourceHandle as Side | undefined,
      toNode: e.target,
      toSide: e.targetHandle as Side | undefined,
      label: e.label as string | undefined,
      color: e.data?.color as string | undefined,
    };
  });

  return { nodes: canvasNodes, edges: canvasEdges };
}
