// Pure-TS clipboard, multi-file drop, and external text paste helpers for the
// native Canvas engine. No React or vendor imports.
import type { CanvasEdge, CanvasNode } from "../types";
import { nodeBBox, unionBBox, type Point } from "./geometry";
import type { CanvasSceneStore } from "./sceneStore";

export const CANVAS_CLIPBOARD_MIME = "obsidian/canvas";

export const TEXT_NODE_SIZE = { width: 250, height: 60 } as const;
export const FILE_NODE_SIZE = { width: 400, height: 400 } as const;
export const LINK_NODE_SIZE = { width: 400, height: 400 } as const;
export const VIDEO_LINK_NODE_SIZE = { width: 640, height: 360 } as const;

export const MULTI_FILE_COLUMNS = 10;
export const MULTI_FILE_GAP = 45;

const VIDEO_URL_RE =
  /(?:youtube\.com|youtu\.be|vimeo\.com|\.mp4(?:$|[?#])|\.webm(?:$|[?#])|\.mov(?:$|[?#])|\.m4v(?:$|[?#]))/i;

export interface CanvasClipboardPayload {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  center: Point;
}

export interface MultiFileDropItem {
  file: string;
  width?: number;
  height?: number;
}

function hexIdFallback(): string {
  let out = "";
  for (let i = 0; i < 16; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

function defaultGenerateId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(8);
    cryptoObj.getRandomValues(bytes);
    let out = "";
    for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
    return out;
  }
  return hexIdFallback();
}

export function serializeSelectionForClipboard(
  store: CanvasSceneStore,
  selectedIds: ReadonlySet<string>,
): CanvasClipboardPayload | null {
  if (selectedIds.size === 0) return null;
  const nodes: CanvasNode[] = [];
  const selectedNodeIds = new Set<string>();
  for (const node of store.nodes.values()) {
    if (!selectedIds.has(node.id)) continue;
    selectedNodeIds.add(node.id);
    nodes.push({ ...node });
  }
  if (nodes.length === 0) return null;
  const bbox = unionBBox(nodes.map(nodeBBox));
  if (!bbox) return null;
  const center: Point = {
    x: (bbox.minX + bbox.maxX) / 2,
    y: (bbox.minY + bbox.maxY) / 2,
  };
  const edges: CanvasEdge[] = [];
  for (const edge of store.edges.values()) {
    if (!selectedNodeIds.has(edge.fromNode) || !selectedNodeIds.has(edge.toNode)) {
      continue;
    }
    edges.push({ ...edge });
  }
  return { nodes, edges, center };
}

export function cloneClipboardPayload(
  payload: CanvasClipboardPayload,
  targetCenter: Point,
  generateId: () => string = defaultGenerateId,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const dx = targetCenter.x - payload.center.x;
  const dy = targetCenter.y - payload.center.y;
  const idMap = new Map<string, string>();
  const nodes = payload.nodes.map((node) => {
    const id = generateId();
    idMap.set(node.id, id);
    return { ...node, id, x: node.x + dx, y: node.y + dy };
  });
  const edges: CanvasEdge[] = [];
  for (const edge of payload.edges) {
    const fromNode = idMap.get(edge.fromNode);
    const toNode = idMap.get(edge.toNode);
    if (!fromNode || !toNode) continue;
    edges.push({ ...edge, id: generateId(), fromNode, toNode });
  }
  return { nodes, edges };
}

export function layoutMultiFileNodes(
  files: readonly MultiFileDropItem[],
  origin: Point,
  generateId: () => string = defaultGenerateId,
): CanvasNode[] {
  const nodes: CanvasNode[] = [];
  let rowTop = origin.y;
  let rowHeight = 0;
  let cursorX = origin.x;
  let column = 0;
  for (const item of files) {
    const width = item.width ?? FILE_NODE_SIZE.width;
    const height = item.height ?? FILE_NODE_SIZE.height;
    if (column >= MULTI_FILE_COLUMNS) {
      column = 0;
      cursorX = origin.x;
      rowTop += rowHeight + MULTI_FILE_GAP;
      rowHeight = 0;
    }
    nodes.push({
      id: generateId(),
      type: "file",
      file: item.file,
      x: cursorX,
      y: rowTop,
      width,
      height,
    });
    cursorX += width + MULTI_FILE_GAP;
    rowHeight = Math.max(rowHeight, height);
    column += 1;
  }
  return nodes;
}

export function parseExternalPasteText(
  text: string,
  center: Point,
  generateId: () => string = defaultGenerateId,
): CanvasNode | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    const size = VIDEO_URL_RE.test(trimmed) ? VIDEO_LINK_NODE_SIZE : LINK_NODE_SIZE;
    return {
      id: generateId(),
      type: "link",
      url: trimmed,
      x: center.x - size.width / 2,
      y: center.y - size.height / 2,
      width: size.width,
      height: size.height,
    };
  }
  return {
    id: generateId(),
    type: "text",
    text: trimmed,
    x: center.x - TEXT_NODE_SIZE.width / 2,
    y: center.y - TEXT_NODE_SIZE.height / 2,
    width: TEXT_NODE_SIZE.width,
    height: TEXT_NODE_SIZE.height,
  };
}
