// Node-creation surface for the canvas: the toolbar adders (text card,
// group, link), the drag-drag duplication, the native drop handler, and
// the double-click adder. Factory over the scene core so identity is
// stable via the caller's useMemo.

import type { DragEvent } from "react";
import type { CanvasXYNode } from "./mapper";
import { routeExternalContent, externalFromDragEvent } from "./clipboard";
import type { SceneCore } from "./scene";

export interface NodeCreatorsDeps {
  scene: SceneCore;
  /** Active canvas tab — its path anchors attachment organization. */
  tab: { path: string };
}

export interface NodeCreators {
  handleAddTextCard: (wx?: number, wy?: number) => void;
  handleAddGroup: () => void;
  handleAddLink: () => void;
  onDrop: (event: DragEvent) => void;
  onNodeDragStart: (event: MouseEvent | TouchEvent, node: CanvasXYNode) => void;
  onNodeDragStop: () => void;
  handleDoubleClick: (e: React.MouseEvent) => void;
}

/** Screen-space center of the viewport, converted to flow coordinates — the
 *  default position for nodes added without an explicit pointer position. */
function flowCenter(scene: SceneCore): { x: number; y: number } {
  const pos = scene.reactFlowInstance.screenToFlowPosition({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  });
  return {
    x: Number.isFinite(pos.x) ? Math.round(pos.x) : 0,
    y: Number.isFinite(pos.y) ? Math.round(pos.y) : 0,
  };
}

export function createNodeCreators(deps: NodeCreatorsDeps): NodeCreators {
  const { scene, tab } = deps;

  const handleAddTextCard = (wx?: number, wy?: number) => {
    const center = flowCenter(scene);
    const x =
      typeof wx === "number" && Number.isFinite(wx) ? Math.round(wx) : center.x;
    const y =
      typeof wy === "number" && Number.isFinite(wy) ? Math.round(wy) : center.y;
    scene.addNode("text", { x, y });
  };

  const handleAddGroup = () => {
    const center = flowCenter(scene);
    scene.addNode("group", { x: center.x, y: center.y });
  };

  const handleAddLink = () => {
    const center = flowCenter(scene);
    scene.addNode("link", { x: center.x, y: center.y });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    const pos = scene.reactFlowInstance.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    const at = {
      x: Number.isFinite(pos.x) ? Math.round(pos.x) : 0,
      y: Number.isFinite(pos.y) ? Math.round(pos.y) : 0,
    };
    void routeExternalContent(externalFromDragEvent(event), {
      scene,
      tab,
      at,
    });
  };

  // Obsidian UX: Hold Alt/Option while dragging to duplicate
  const onNodeDragStart = (
    event: MouseEvent | TouchEvent,
    node: CanvasXYNode,
  ) => {
    if ("altKey" in event && event.altKey) {
      const cloneId = `${node.type?.replace("canvas", "").toLowerCase() || "card"}-${Date.now()}`;
      const cloneNode: CanvasXYNode = {
        ...node,
        id: cloneId,
        position: { ...node.position },
        selected: false,
      };
      scene.addNodes([cloneNode]);
    }
  };

  const onNodeDragStop = () => {
    scene.saveNow();
  };

  // Obsidian UX: Double-click empty canvas to create text card
  const handleDoubleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.classList.contains("react-flow__pane")) {
      const pos = scene.reactFlowInstance.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });
      const x = Number.isFinite(pos.x) ? pos.x : undefined;
      const y = Number.isFinite(pos.y) ? pos.y : undefined;
      handleAddTextCard(x, y);
    }
  };

  return {
    handleAddTextCard,
    handleAddGroup,
    handleAddLink,
    onDrop,
    onNodeDragStart,
    onNodeDragStop,
    handleDoubleClick,
  };
}
