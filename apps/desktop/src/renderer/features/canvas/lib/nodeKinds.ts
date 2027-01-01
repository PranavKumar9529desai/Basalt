// Pure Canvas node defaults, size tables, and JSON Canvas node factories.
import type { CanvasNode } from "../types";
import { classifyFileType } from "./fileType";

export { classifyFileType } from "./fileType";

export const TEXT_SIZE = { width: 250, height: 60 } as const;
export const LINK_SIZE = { width: 400, height: 400 } as const;
export const VIDEO_LINK_SIZE = { width: 640, height: 360 } as const;
export const GROUP_SIZE = { width: 400, height: 400 } as const;
export const MIN_NODE_SIZE = { width: 50, height: 50 } as const;

export const FILE_SIZE = {
  image: { width: 400, height: 400 },
  audio: { width: 400, height: 50 },
  file: { width: 400, height: 400 },
} as const;

export type CanvasFileType = "image" | "audio" | "file";

const VIDEO_URL_RE =
  /(?:youtube\.com|youtu\.be|vimeo\.com|\.mp4(?:$|[?#])|\.webm(?:$|[?#])|\.mov(?:$|[?#])|\.m4v(?:$|[?#]))/i;

export function linkSizeForUrl(
  url: string,
): { width: number; height: number } {
  return VIDEO_URL_RE.test(url) ? VIDEO_LINK_SIZE : LINK_SIZE;
}

export function fileSizeForPath(
  path: string,
): { width: number; height: number } {
  return FILE_SIZE[classifyFileType(path)];
}

export function createTextNode(
  id: string,
  x: number,
  y: number,
  text = "New Note",
  color?: string,
): Extract<CanvasNode, { type: "text" }> {
  const node: Extract<CanvasNode, { type: "text" }> = {
    id,
    type: "text",
    text,
    x: Math.round(x),
    y: Math.round(y),
    width: TEXT_SIZE.width,
    height: TEXT_SIZE.height,
  };
  if (color !== undefined) node.color = color;
  return node;
}

export function createFileNode(
  id: string,
  file: string,
  x: number,
  y: number,
  fileType: CanvasFileType = classifyFileType(file),
  color?: string,
): Extract<CanvasNode, { type: "file" }> {
  const size = FILE_SIZE[fileType];
  const node: Extract<CanvasNode, { type: "file" }> = {
    id,
    type: "file",
    file,
    x: Math.round(x),
    y: Math.round(y),
    width: size.width,
    height: size.height,
  };
  if (color !== undefined) node.color = color;
  return node;
}

export function createLinkNode(
  id: string,
  url: string,
  x: number,
  y: number,
  color?: string,
): Extract<CanvasNode, { type: "link" }> {
  const size = linkSizeForUrl(url);
  const node: Extract<CanvasNode, { type: "link" }> = {
    id,
    type: "link",
    url,
    x: Math.round(x),
    y: Math.round(y),
    width: size.width,
    height: size.height,
  };
  if (color !== undefined) node.color = color;
  return node;
}

export const UNTITLED_GROUP_LABEL = "Untitled group";

export function createGroupNode(
  id: string,
  label: string = UNTITLED_GROUP_LABEL,
  x: number,
  y: number,
  width: number = GROUP_SIZE.width,
  height: number = GROUP_SIZE.height,
  color?: string,
): Extract<CanvasNode, { type: "group" }> {
  const node: Extract<CanvasNode, { type: "group" }> = {
    id,
    type: "group",
    label,
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
  };
  if (color !== undefined) node.color = color;
  return node;
}
