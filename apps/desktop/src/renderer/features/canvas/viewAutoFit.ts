import type { CanvasSceneStore } from "./engine/sceneStore";
import { MIN_NODE_SIZE } from "./lib/nodeKinds";
import type { CanvasNodeRenderer } from "./render/nodeRenderer";

const MAX_AUTOFIT = 2000;

export function autoFitCanvasNode(
  store: CanvasSceneStore,
  nodeRenderer: CanvasNodeRenderer,
  nodeId: string,
  axis: "width" | "height",
): boolean {
  const node = store.getNode(nodeId);
  if (!node) return false;
  const el = nodeRenderer.getNodeElement(nodeId);
  const content = el?.querySelector<HTMLElement>(
    ".canvas-card-preview, .canvas-card-editor, .canvas-file-message",
  );
  if (!content) return false;
  let width = node.width;
  let height = node.height;
  if (axis === "height") {
    const measured =
      content.scrollHeight || Math.ceil(content.getBoundingClientRect().height);
    height = Math.max(
      MIN_NODE_SIZE.height,
      Math.min(MAX_AUTOFIT, measured + 32),
    );
  } else {
    const measured =
      content.scrollWidth || Math.ceil(content.getBoundingClientRect().width);
    width = Math.max(MIN_NODE_SIZE.width, Math.min(MAX_AUTOFIT, measured + 40));
  }
  if (width === node.width && height === node.height) return false;
  store.batch(
    () => store.updateNode(nodeId, { width, height }),
    { overrideHistory: true },
  );
  return true;
}
