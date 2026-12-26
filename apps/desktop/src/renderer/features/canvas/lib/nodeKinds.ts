// Canvas node kinds — one registration point for every node the canvas can
// hold. A kind owns its JSON Canvas identity (documentType), its ReactFlow
// nodeType + component, the mapper arms (toXYFlow/toDocument), its creation
// geometry (create), and — for kinds reachable from external content — the
// intake claims (accepts/createFromPayload).
//
// Before this registry, the kind list was duplicated in 5+ places: the
// mapper's two switches, CanvasView's nodeTypes literal, the ghost-card
// commit, the clipboard adders, createNodes' three adders. Adding one kind
// touched ~6 files. Now it is one file.
//
// The ghost card is deliberately NOT a kind — it is a transient gesture
// artifact in connections.ts, never serialized.

import type { ComponentType } from "react";
import type { NodeProps, NodeTypes, XYPosition } from "@xyflow/react";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { CanvasNode } from "../types";
import type { CanvasXYNode } from "./mapper";
import type { ExternalContent, IntakeContext } from "./clipboard";
import { TextCardNode } from "../nodes/TextCardNode";
import { FileNode } from "../nodes/FileNode";
import { LinkNode } from "../nodes/LinkNode";
import { GroupNode } from "../nodes/GroupNode";
import { UnknownCardNode } from "../nodes/UnknownCardNode";
import { GhostCardNode } from "../nodes/GhostCardNode";
import { classifyFileType } from "./fileType";

export { classifyFileType } from "./fileType";

type BuiltinCanvasNodeType =
  | "canvasText"
  | "canvasFile"
  | "canvasLink"
  | "canvasGroup";

/** Open union: built-in kinds plus any future/unknown nodeType string. */
export type CanvasNodeType = BuiltinCanvasNodeType | (string & {});

export interface CanvasNodeKind<
  DNode extends CanvasNode = CanvasNode,
  XNode extends CanvasXYNode = CanvasXYNode,
> {
  /** JSON Canvas identity (ADR-028) — what the persisted document stores. */
  readonly documentType: DNode["type"];
  /** ReactFlow `<nodeTypes>` key this kind renders under. */
  readonly nodeType: string;
  readonly component: ComponentType<NodeProps<XNode>>;
  /** Mapper arm: JSON Canvas document node → XYFlow node (was mapper switch). */
  readonly toXYFlow: (node: DNode) => XNode;
  /** Mapper arm: XYFlow node → JSON Canvas document node (reverse switch). */
  readonly toDocument: (node: XNode) => DNode;
  /** New-node factory at a top-left position (uncentered). */
  readonly create: (at: XYPosition, opts?: Record<string, unknown>) => XNode;
  /** Intake claim: does this kind own the given external content? */
  readonly accepts?: (content: ExternalContent) => boolean;
  /** Materialize external content into nodes (centered on `ctx.at`). The
   *  router resolves `at` before calling — it is always present here. */
  readonly createFromPayload?: (
    content: ExternalContent,
    ctx: IntakeContext & { at: XYPosition },
  ) => Promise<XNode[]>;
}

import { getCanvasFeatureState } from "./canvasFeatureState";

function defineCanvasKind<
  DNode extends CanvasNode = CanvasNode,
  XNode extends CanvasXYNode = CanvasXYNode,
>(kind: CanvasNodeKind<DNode, XNode>): CanvasNodeKind {
  return kind as unknown as CanvasNodeKind;
}

function allNodeKinds(): readonly CanvasNodeKind[] {
  const state = getCanvasFeatureState();
  if (!state || state.extraNodeKinds.length === 0) return BUILTIN_NODE_KINDS;
  return [
    ...BUILTIN_NODE_KINDS,
    ...(state.extraNodeKinds as CanvasNodeKind[]),
  ];
}

export function registerCanvasNodeKind<
  DNode extends CanvasNode = CanvasNode,
  XNode extends CanvasXYNode = CanvasXYNode,
>(kind: CanvasNodeKind<DNode, XNode>): void {
  if (
    allNodeKinds().some(
      (k) =>
        k.documentType === kind.documentType || k.nodeType === kind.nodeType,
    )
  ) {
    throw new TypeError(
      `duplicate canvas node kind: ${kind.documentType}/${kind.nodeType}`,
    );
  }
  const state = getCanvasFeatureState();
  if (!state) throw new TypeError("Canvas node-kind registry unavailable.");
  state.extraNodeKinds.push(kind);
  state.nodeTypesCache = null;
}

export function kindByDocumentType(type: string): CanvasNodeKind | undefined {
  return allNodeKinds().find((k) => k.documentType === type);
}

export function kindByNodeType(type: string): CanvasNodeKind | undefined {
  return allNodeKinds().find((k) => k.nodeType === type);
}

/** First kind whose intake claim accepts the content — registration order IS
 *  routing priority. */
export function kindForContent(
  content: ExternalContent,
): CanvasNodeKind | undefined {
  return allNodeKinds().find((k) => k.accepts?.(content));
}

/** `<ReactFlow nodeTypes>` map: every registered kind + the ghost card. */
export function assembleNodeTypes(): NodeTypes {
  const state = getCanvasFeatureState();
  const cached = state?.nodeTypesCache as NodeTypes | null | undefined;
  if (cached) return cached;
  const map: NodeTypes = {
    canvasGhost: GhostCardNode,
    canvasUnknown: UnknownCardNode,
  };
  for (const k of allNodeKinds()) map[k.nodeType] = k.component;
  if (state) state.nodeTypesCache = map;
  return map;
}

// shared geometry + resolution.
/** Fallback chain mirroring the old mapper: style → measured → node.width →
 *  kind default. */
function resolveNodeDimensions(
  node: CanvasXYNode,
  defaults: { width: number; height: number },
): { width: number; height: number } {
  const rawW =
    typeof node.style?.width === "number"
      ? node.style.width
      : parseInt(String(node.style?.width), 10);
  const rawH =
    typeof node.style?.height === "number"
      ? node.style.height
      : parseInt(String(node.style?.height), 10);
  const width = Math.round(
    rawW ||
      node.measured?.width ||
      (node.width as number | undefined) ||
      defaults.width,
  );
  const height = Math.round(
    rawH ||
      node.measured?.height ||
      (node.height as number | undefined) ||
      defaults.height,
  );
  return { width, height };
}

const TEXT_SIZE = { width: 250, height: 140 } as const;
const LINK_SIZE = { width: 260, height: 100 } as const;
const GROUP_SIZE = { width: 400, height: 300 } as const;

function makeTextNode(at: XYPosition, text: string): CanvasXYNode {
  return {
    id: `text-${Date.now()}`,
    type: "canvasText",
    position: at,
    width: TEXT_SIZE.width,
    height: TEXT_SIZE.height,
    initialWidth: TEXT_SIZE.width,
    initialHeight: TEXT_SIZE.height,
    style: { width: TEXT_SIZE.width, height: TEXT_SIZE.height },
    data: { text },
  };
}

function makeLinkNode(at: XYPosition, url: string): CanvasXYNode {
  return {
    id: `link-${Date.now()}`,
    type: "canvasLink",
    position: at,
    width: LINK_SIZE.width,
    height: LINK_SIZE.height,
    initialWidth: LINK_SIZE.width,
    initialHeight: LINK_SIZE.height,
    style: { width: LINK_SIZE.width, height: LINK_SIZE.height },
    data: { url },
  };
}

function makeGroupNode(at: XYPosition, label: string): CanvasXYNode {
  return {
    id: `group-${Date.now()}`,
    type: "canvasGroup",
    position: at,
    width: GROUP_SIZE.width,
    height: GROUP_SIZE.height,
    initialWidth: GROUP_SIZE.width,
    initialHeight: GROUP_SIZE.height,
    style: { width: GROUP_SIZE.width, height: GROUP_SIZE.height, zIndex: -1 },
    data: { label },
  };
}

const FILE_SIZE = {
  image: { width: 360, height: 280 },
  audio: { width: 320, height: 120 },
  file: { width: 300, height: 220 },
} as const;

function makeFileNode(
  at: XYPosition,
  file: string,
  fileType: "image" | "audio" | "file" = "file",
): CanvasXYNode {
  const size = FILE_SIZE[fileType];
  return {
    id: `file-${Date.now()}`,
    type: "canvasFile",
    position: at,
    width: size.width,
    height: size.height,
    initialWidth: size.width,
    initialHeight: size.height,
    style: { width: size.width, height: size.height },
    data: { file },
  };
}

// built-in kinds (registration order = intake priority).
const BUILTIN_NODE_KINDS: readonly CanvasNodeKind[] = Object.freeze([
  defineCanvasKind<Extract<CanvasNode, { type: "text" }>, CanvasXYNode>({
    documentType: "text",
    nodeType: "canvasText",
    component: TextCardNode,
    toXYFlow: (node) => ({
      id: node.id,
      type: "canvasText",
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height,
      initialWidth: node.width,
      initialHeight: node.height,
      style: { width: node.width, height: node.height, zIndex: 1 },
      data: { text: node.text, color: node.color },
    }),
    toDocument: (node) => {
      const { width, height } = resolveNodeDimensions(node, TEXT_SIZE);
      return {
        id: node.id,
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        width,
        height,
        type: "text",
        text: (node.data.text as string) || "",
        color: node.data.color as string | undefined,
      };
    },
    create: (at, opts) => makeTextNode(at, (opts?.text as string) ?? "New Note"),
    // Text claim excludes URLs — the link kind (registered after) owns them.
    accepts: (content) =>
      content.kind === "text" && !/^https?:\/\//i.test(content.text),
    createFromPayload: async (content, ctx) => {
      if (content.kind !== "text") return [];
      return [makeTextNode(centeredAt(ctx, TEXT_SIZE), content.text)];
    },
  }),

  defineCanvasKind<Extract<CanvasNode, { type: "file" }>, CanvasXYNode>({
    documentType: "file",
    nodeType: "canvasFile",
    component: FileNode,
    toXYFlow: (node) => ({
      id: node.id,
      type: "canvasFile",
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height,
      initialWidth: node.width,
      initialHeight: node.height,
      style: { width: node.width, height: node.height, zIndex: 1 },
      data: { file: node.file, subpath: node.subpath, color: node.color },
    }),
    toDocument: (node) => {
      const { width, height } = resolveNodeDimensions(node, FILE_SIZE.file);
      return {
        id: node.id,
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        width,
        height,
        type: "file",
        file: (node.data.file as string) || "",
        subpath: node.data.subpath as string | undefined,
        color: node.data.color as string | undefined,
      };
    },
    create: (at, opts) =>
      makeFileNode(
        at,
        (opts?.file as string) ?? "",
        opts?.fileType as "image" | "audio" | "file" | undefined,
      ),
    accepts: (content) =>
      content.kind === "image" ||
      content.kind === "uri" ||
      content.kind === "path",
    createFromPayload: async (content, ctx) => {
      if (content.kind === "image") {
        const path = await saveImage(
          content.name,
          content.bytes,
          ctx.tab.path,
          ctx.endpoints,
        );
        if (!path) return [];
        return [makeFileNode(centeredAt(ctx, FILE_SIZE.image), path, "image")];
      }
      if (content.kind === "uri") {
        const results = await Promise.allSettled(
          content.uris.map((uri) => copyUri(uri, ctx.tab.path, ctx.endpoints)),
        );
        const nodes: CanvasXYNode[] = [];
        for (const result of results) {
          const res = result.status === "fulfilled" ? result.value : null;
          if (res?.path) {
            const fileType = classifyFileType(res.path);
            nodes.push(
              makeFileNode(
                centeredAt(ctx, FILE_SIZE[fileType]),
                res.path,
                fileType,
              ),
            );
          }
        }
        return nodes;
      }
      if (content.kind === "path") {
        return [makeFileNode(centeredAt(ctx, FILE_SIZE.file), content.path)];
      }
      return [];
    },
  }),

  defineCanvasKind<Extract<CanvasNode, { type: "link" }>, CanvasXYNode>({
    documentType: "link",
    nodeType: "canvasLink",
    component: LinkNode,
    toXYFlow: (node) => ({
      id: node.id,
      type: "canvasLink",
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height,
      initialWidth: node.width,
      initialHeight: node.height,
      style: { width: node.width, height: node.height, zIndex: 1 },
      data: { url: node.url, color: node.color },
    }),
    toDocument: (node) => {
      const { width, height } = resolveNodeDimensions(node, LINK_SIZE);
      return {
        id: node.id,
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        width,
        height,
        type: "link",
        url: (node.data.url as string) || "",
        color: node.data.color as string | undefined,
      };
    },
    create: (at, opts) => makeLinkNode(at, (opts?.url as string) ?? "https://"),
    accepts: (content) =>
      content.kind === "text" && /^https?:\/\//i.test(content.text),
    createFromPayload: async (content, ctx) => {
      if (content.kind !== "text") return [];
      return [makeLinkNode(centeredAt(ctx, LINK_SIZE), content.text)];
    },
  }),

  defineCanvasKind<Extract<CanvasNode, { type: "group" }>, CanvasXYNode>({
    documentType: "group",
    nodeType: "canvasGroup",
    component: GroupNode,
    toXYFlow: (node) => ({
      id: node.id,
      type: "canvasGroup",
      position: { x: node.x, y: node.y },
      width: node.width,
      height: node.height,
      initialWidth: node.width,
      initialHeight: node.height,
      style: { width: node.width, height: node.height, zIndex: -1 },
      data: {
        label: node.label,
        background: node.background,
        backgroundStyle: node.backgroundStyle,
        color: node.color,
      },
    }),
    toDocument: (node) => {
      const { width, height } = resolveNodeDimensions(node, GROUP_SIZE);
      return {
        id: node.id,
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        width,
        height,
        type: "group",
        label: node.data.label as string | undefined,
        background: node.data.background as string | undefined,
        backgroundStyle: node.data.backgroundStyle as
          | "cover"
          | "ratio"
          | "repeat"
          | undefined,
        color: node.data.color as string | undefined,
      };
    },
    create: (at, opts) => makeGroupNode(at, (opts?.label as string) ?? "Group"),
  }),

]);

// helpers.
/** Top-left position that centers a node of `size` on the intake point. */
function centeredAt(
  ctx: IntakeContext & { at: XYPosition },
  size: { width: number; height: number },
): XYPosition {
  return {
    x: ctx.at.x - size.width / 2,
    y: ctx.at.y - size.height / 2,
  };
}

async function saveImage(
  name: string,
  bytes: Uint8Array,
  notePath: string,
  endpoints?: EndpointTables,
): Promise<string | null> {
  try {
    if (!endpoints) throw new Error("Canvas endpoints unavailable");
    const res = await endpoints.queries
      .save_attachment({
        name,
        data: Array.from(bytes),
        note_path: notePath,
      })
      .then(expectSuccess);
    return res?.path ?? null;
  } catch (err) {
    console.error("Canvas paste: failed to save image", err);
    return null;
  }
}

async function copyUri(
  uri: string,
  notePath: string,
  endpoints?: EndpointTables,
): Promise<SaveAttachmentResult | null> {
  try {
    if (!endpoints) throw new Error("Canvas endpoints unavailable");
    return await endpoints.queries
      .copy_attachment_from_path({
        source_path: fileUriToPath(uri),
        note_path: notePath,
      })
      .then(expectSuccess);
  } catch (err) {
    console.error("Canvas paste: failed to copy file", err);
    return null;
  }
}

/** `file:///home/u/a.png` → `/home/u/a.png`; plain paths pass through. */
export function fileUriToPath(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  return decodeURIComponent(uri.slice("file://".length));
}

interface SaveAttachmentResult {
  path: string;
  name: string;
}
