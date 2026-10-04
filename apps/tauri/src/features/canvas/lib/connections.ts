import type { RefObject } from "react";
import {
  MarkerType,
  type Connection,
  type Edge,
  type OnConnect,
  type OnConnectEnd,
  type OnConnectStart,
} from "@xyflow/react";
import type { CanvasXYNode } from "./mapper";
import type { SceneCore } from "./scene";
import { kindByDocumentType } from "./nodeKinds";

const STROKE_COLOR = "var(--sat-accent-primary, #6366f1)";

/** Shape a completed handle-to-handle connection into a bezier edge with the
 * canvas's accent stroke + closed arrowhead. */
export function makeConnectionEdge(connection: Connection): Edge {
  return {
    ...connection,
    id: `edge-${Date.now()}`,
    type: "bezier",
    markerEnd: { type: MarkerType.ArrowClosed, color: STROKE_COLOR },
    style: { stroke: STROKE_COLOR, strokeWidth: 2 },
  };
}

export interface GhostHandlersDeps {
  scene: SceneCore & {
    reactFlowInstance: NonNullable<SceneCore["reactFlowInstance"]>;
  };
  connectingNodeRef: RefObject<{
    nodeId: string;
    handleId: string | null;
  } | null>;
}

export interface GhostHandlers {
  onConnect: OnConnect;
  onConnectStart: OnConnectStart;
  onConnectEnd: OnConnectEnd;
}

/**
 * The connect gesture end-to-end: obsidian UX — dragging from a node's handle
 * onto empty pane space spawns a ghost preview card connected by a dashed
 * edge; committing turns the ghost into a real text card, dismissing removes
 * it. Dropping onto another node's handle makes a normal edge instead.
 * Factory (not a hook) so the refs pass through explicitly; identity is
 * stable via the caller's useMemo.
 */
export function createGhostHandlers(deps: GhostHandlersDeps): GhostHandlers {
  const { scene, connectingNodeRef } = deps;
  const { reactFlowInstance } = scene;

  const commitGhost = (
    pos: { x: number; y: number },
    sourceId: string,
    sourceHandle?: string,
  ) => {
    const textKind = kindByDocumentType("text");
    if (!textKind) return;
    const realCard = textKind.create(pos);
    const realEdge: Edge = {
      id: `edge-${Date.now()}`,
      source: sourceId,
      sourceHandle: sourceHandle ?? undefined,
      target: realCard.id,
      targetHandle: "left",
      type: "bezier",
      markerEnd: { type: MarkerType.ArrowClosed, color: STROKE_COLOR },
      style: { stroke: STROKE_COLOR, strokeWidth: 2 },
    };
    scene.commitGhost({ nodes: [realCard], edges: [realEdge] });
  };

  const onConnect: OnConnect = (connection) => {
    scene.clearGhost();
    connectingNodeRef.current = null;
    scene.addEdges([makeConnectionEdge(connection)]);
  };

  const onConnectStart: OnConnectStart = (_, { nodeId, handleId }) => {
    if (nodeId) {
      connectingNodeRef.current = { nodeId, handleId: handleId ?? null };
    }
  };

  const onConnectEnd: OnConnectEnd = (event) => {
    if (!connectingNodeRef.current) return;
    const target = event.target as HTMLElement;
    const isPane = target?.classList.contains("react-flow__pane");
    if (isPane) {
      const clientX =
        (event as MouseEvent).clientX ??
        (event as TouchEvent).changedTouches?.[0]?.clientX;
      const clientY =
        (event as MouseEvent).clientY ??
        (event as TouchEvent).changedTouches?.[0]?.clientY;
      if (clientX !== undefined && clientY !== undefined) {
        const pos = reactFlowInstance.screenToFlowPosition({
          x: clientX,
          y: clientY,
        });
        const ghostNodeId = `ghost-${Date.now()}`;
        const sourceId = connectingNodeRef.current.nodeId;
        const sourceHandle = connectingNodeRef.current.handleId ?? undefined;

        const ghostNode: CanvasXYNode = {
          id: ghostNodeId,
          type: "canvasGhost" as CanvasXYNode["type"],
          position: { x: pos.x - 110, y: pos.y - 50 },
          width: 220,
          height: 100,
          initialWidth: 220,
          initialHeight: 100,
          style: { width: 220, height: 100 },
          data: {
            onCommit: () =>
              commitGhost(
                { x: pos.x - 125, y: pos.y - 70 },
                sourceId,
                sourceHandle,
              ),
            onDismiss: () => scene.clearGhost(),
          },
        };

        const ghostEdge: Edge = {
          id: `ghost-edge-${Date.now()}`,
          source: sourceId,
          sourceHandle,
          target: ghostNodeId,
          targetHandle: "left",
          type: "bezier",
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: STROKE_COLOR,
          },
          style: {
            stroke: STROKE_COLOR,
            strokeWidth: 2,
            strokeDasharray: "5,5",
          },
        };

        scene.addTransient([ghostNode], [ghostEdge]);
      }
    }
    connectingNodeRef.current = null;
  };

  return { onConnect, onConnectStart, onConnectEnd };
}
