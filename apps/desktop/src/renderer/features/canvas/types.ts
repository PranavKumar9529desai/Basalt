// Canvas document model (JSON Canvas v1.0 subset — ADR-028). The node union
// is discriminated on `type`; rendering/copy surfaces consume it via mapper.
interface BaseNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

interface TextNode extends BaseNode {
  type: "text";
  text: string;
}

interface FileNode extends BaseNode {
  type: "file";
  file: string;
  subpath?: string;
}

interface LinkNode extends BaseNode {
  type: "link";
  url: string;
}

interface GroupNode extends BaseNode {
  type: "group";
  label?: string;
  background?: string;
  backgroundStyle?: "cover" | "ratio" | "repeat";
}

export type CanvasNode = TextNode | FileNode | LinkNode | GroupNode;

export type Side = "top" | "right" | "bottom" | "left";
type EndShape = "none" | "arrow";

export interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: Side;
  fromEnd?: EndShape;
  toNode: string;
  toSide?: Side;
  toEnd?: EndShape;
  color?: string;
  label?: string;
}

export interface CanvasDocument {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
}
