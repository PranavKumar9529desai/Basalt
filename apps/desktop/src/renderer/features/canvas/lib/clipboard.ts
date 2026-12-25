// Canvas clipboard — feature-local copy/paste (ADR-041 §Decision 2/3). Two channels:
// 1. Internal typed store (session-only, module-scope map — the feature owns
//    its clipboard, no shared-layer imports) carrying node JSON snapshots so
//    a copy pastes into any canvas and repeats cascade with an offset.
// 2. The OS clipboard (text/plain, image, text/uri-list) so copies land in
//    notes and other apps, and pastes pull real files/images into the canvas.

import type { Edge, ReactFlowInstance, XYPosition } from "@xyflow/react";
import type { CanvasDocument, CanvasNode } from "../types";
import type { CanvasXYNode } from "./mapper";
import { mapToCanvasDocument, mapToXYFlow } from "./mapper";
import { pathWithoutExt } from "@workspace/ui";
import { kindForContent, classifyFileType, fileUriToPath } from "./nodeKinds";
import type { CanvasScene } from "./scene";
import {
  createClipboard,
  imageExtensionForMime,
  type EndpointTables,
} from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import type { MutableRefObject } from "react";
export { classifyFileType, fileUriToPath };

/** Key for canvas node snapshots in the feature-local typed store. */
const CANVAS_NODES_KEY = "canvas:nodes" as const;

/** Offset applied on every paste so repeated pastes cascade (Obsidian-style). */
export const CANVAS_PASTE_OFFSET = 80;

export interface CanvasClipboardSnapshot {
  v: 1;
  doc: CanvasDocument;
}

// Feature-local typed store.
const typed = new Map<string, unknown>();

function writeCanvasTyped(key: string, value: unknown): void {
  typed.set(key, value);
}

function readCanvasTyped<T = unknown>(key: string): T | null {
  return (typed.get(key) as T | undefined) ?? null;
}

// Snapshot (copy).
/** Snapshot the current selection as a versioned canvas document. Returns
 *  null when nothing is selected (caller then falls back to the default
 *  copy behavior). */
export function buildCanvasSnapshot(
  nodes: CanvasXYNode[],
  edges: Edge[],
): CanvasClipboardSnapshot | null {
  const selected = nodes.filter((n) => n.selected);
  if (selected.length === 0) return null;
  return { v: 1, doc: mapToCanvasDocument(selected, edges) };
}

/** Plain-text form of a snapshot: file nodes as `[[wikilink]]` (extension
 *  removed), links as URLs, text nodes as their content. Pasting a canvas
 *  copy into a note thus inserts usable links. */
export function plainTextOfDocument(doc: CanvasDocument): string {
  return (doc.nodes ?? [])
    .map((n) => {
      if (n.type === "file") return `[[${pathWithoutExt(n.file)}]]`;
      if (n.type === "link") return n.url;
      if (n.type === "text") return n.text;
      return "";
    })
    .filter((s) => s.length > 0)
    .join("\n");
}

/** Offset every node by CANVAS_PASTE_OFFSET and assign fresh ids so repeated
 *  pastes cascade. Snapshot edges are remapped through the id map; edges to
 *  nodes outside the selection are dropped. */
export function remapSnapshotForPaste(
  snapshot: CanvasClipboardSnapshot,
): CanvasDocument {
  const salt = Date.now();
  const idMap = new Map<string, string>();
  const nodes: CanvasNode[] = (snapshot.doc.nodes ?? []).map((n, i) => {
    const freshId = `${n.type}-${salt}-${i}`;
    idMap.set(n.id, freshId);
    return {
      ...n,
      id: freshId,
      x: n.x + CANVAS_PASTE_OFFSET,
      y: n.y + CANVAS_PASTE_OFFSET,
    };
  });
  const edges = (snapshot.doc.edges ?? [])
    .map((e) => ({
      ...e,
      id: `${e.id}-${salt}`,
      fromNode: idMap.get(e.fromNode) ?? "",
      toNode: idMap.get(e.toNode) ?? "",
    }))
    .filter((e) => e.fromNode !== "" && e.toNode !== "");
  return { nodes, edges };
}

// OS clipboard payload.

export interface PastePayload {
  /** First encoded image on the clipboard, if any. */
  image: {
    bytes: Uint8Array;
    name: string;
  } | null;
  /** `file://` URIs or OS file paths (file-manager copies). */
  uris: string[];
  /** Plain text, for smart URL → link / path → file / else text card. */
  text: string;
}

/** Test seam — how the feature reads the OS clipboard. */
export interface PasteOsReader {
  readText(): Promise<string>;
  readImage(): Promise<{
    bytes: Uint8Array;
    mime?: string;
  } | null>;
  readUriList(): Promise<string[]>;
}

/** `text/uri-list` exists only on the async Clipboard API; there is no native
 *  equivalent, so this is the one read that still goes through Chromium and
 *  can raise its permission bubble. `readPastePayload` only calls it when the
 *  clipboard held neither text nor an image (i.e. a file-manager copy). */
async function webReadUriList(): Promise<string[]> {
  try {
    const items = await navigator.clipboard.read();
    if (items[0]?.types.includes("text/uri-list")) {
      const blob = await items[0].getType("text/uri-list");
      const raw = new TextDecoder().decode(await blob.arrayBuffer());
      return raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith("file://"));
    }
  } catch {
    // Unavailable.
  }
  return [];
}

/** Host-first reader: text and images come from the OS clipboard through
 *  `@workspace/platform`, because `navigator.clipboard.read*` is
 *  permission-gated and Chromium pops an "allow clipboard" bubble inside the
 *  app window. */
const nativePasteOsReader: PasteOsReader = {
  readText: () => createClipboard(getViewEndpoints()).readText(),
  async readImage() {
    const image = await createClipboard(getViewEndpoints()).readImage();
    if (!image) return null;
    return {
      bytes: image.data,
      mime: image.mime,
    };
  },
  readUriList: webReadUriList,
};

/**
 * Read everything the OS clipboard can offer for a canvas paste. A paste
 * event with a dataTransfer is authoritative (Chromium puts files/images
 * there) and is read on its own; otherwise the OS reader is consulted. Pure
 * of DOM side effects besides encoding; unit-testable with a stubbed reader.
 */
export async function readPastePayload(
  event: ClipboardEvent | null,
  os: PasteOsReader = nativePasteOsReader,
): Promise<PastePayload> {
  if (event?.clipboardData) {
    const files = Array.from(event.clipboardData.files ?? []);
    const imageFile = files.find((f) => f.type.startsWith("image/"));
    const image = imageFile
      ? {
          bytes: new Uint8Array(await imageFile.arrayBuffer()),
          name: imageFile.name || "pasted-image.png",
        }
      : null;
    const nonImageFiles = files
      .filter((f) => !f.type.startsWith("image/"))
      .map((f) => (f as { path?: string }).path || f.name);
    const uris = event.clipboardData
      .getData("text/uri-list")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("file://"));
    return {
      image,
      uris: [...uris, ...nonImageFiles],
      text: event.clipboardData.getData("text/plain"),
    };
  }

  const [image, text] = await Promise.all([os.readImage(), os.readText()]);
  return {
    image: image
      ? {
          bytes: image.bytes,
          name: `pasted-image.${imageExtensionForMime(image.mime ?? "image/png")}`,
        }
      : null,
    // Only a file-manager copy reaches this read; probing it on every paste
    // would make Chromium ask for clipboard permission each time.
    uris: image || text ? [] : await os.readUriList(),
    text,
  };
}

// Content intake (drop + paste).
/** Normalized external content — the shape both drop and paste feed the
 *  intake router. Sources (DragEvent, paste payload, file-tree drop) are
 *  each reduced to these kinds; the router then claims them by node kind
 *  registration order. */
export type ExternalContent =
  | { kind: "text"; text: string }
  | { kind: "uri"; uris: string[] }
  | {
      kind: "image";
      name: string;
      bytes: Uint8Array;
    }
  | { kind: "path"; path: string };

function createOsReader(endpoints?: EndpointTables): PasteOsReader {
  if (!endpoints) return nativePasteOsReader;
  return {
    readText: () => createClipboard(endpoints).readText(),
    async readImage() {
      const image = await createClipboard(endpoints).readImage();
      if (!image) return null;
      return {
        bytes: image.data,
        mime: image.mime,
      };
    },
    readUriList: webReadUriList,
  };
}

/** Where pasted/dropped content lands: the scene (append target + flow
 *  position resolution) and the active tab (attachment organization). */
export interface IntakeContext {
  scene: Pick<CanvasScene, "addNodes" | "reactFlowInstance">;
  tab: { path: string };
  /** Injected endpoint tables when mounted inside a vendor escape root. */
  endpoints?: EndpointTables;
  /** Flow-coordinate insertion point (defaults to pane center). */
  at?: XYPosition;
}

/** DragEvent → external content. File drops become paths; text drops stay
 *  text (URL/link classification belongs to the router). */
export function externalFromDragEvent(e: {
  dataTransfer: DataTransfer | null;
}): ExternalContent[] {
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length > 0) {
    return files.map((f) => ({
      kind: "path" as const,
      path: (f as { path?: string }).path || f.name,
    }));
  }
  const text = e.dataTransfer?.getData("text/plain")?.trim();
  return text ? [{ kind: "text", text }] : [];
}

/** Paste payload → external content, in routing order (image, uris, text). */
function externalFromPastePayload(p: PastePayload): ExternalContent[] {
  const items: ExternalContent[] = [];
  if (p.image) {
    items.push({
      kind: "image",
      name: p.image.name,
      bytes: p.image.bytes,
    });
  }
  if (p.uris.length > 0) items.push({ kind: "uri", uris: p.uris });
  const text = p.text.trim();
  if (text) items.push({ kind: "text", text });
  return items;
}

/** Insertion point for intake without an explicit position: the pane center
 *  in flow coordinates. */
function flowCenterOf(instance: ReactFlowInstance): XYPosition {
  const pos = instance.screenToFlowPosition({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  });
  return {
    x: Number.isFinite(pos.x) ? Math.round(pos.x) : 0,
    y: Number.isFinite(pos.y) ? Math.round(pos.y) : 0,
  };
}

/** Route external content to canvas nodes: for each item, the first node
 *  kind whose claim accepts it materializes nodes (createFromPayload) which
 *  are appended to the scene. Unclaimed content is a no-op. */
export async function routeExternalContent(
  items: ExternalContent[],
  ctx: IntakeContext,
): Promise<void> {
  for (const item of items) {
    const kind = kindForContent(item);
    if (!kind?.createFromPayload) continue;
    const at = ctx.at ?? flowCenterOf(ctx.scene.reactFlowInstance);
    const nodes = await kind.createFromPayload(item, { ...ctx, at });
    if (nodes.length > 0) ctx.scene.addNodes(nodes);
  }
}

// Clipboard orchestration (scene-facing).
/** Copy/paste against a live scene. Reads the render-fresh nodes/edges via
 *  sceneRef; appends via the scene funnel (saves). */
export interface CanvasClipboard {
  copy(): void;
  paste(): Promise<void>;
}

export function createCanvasClipboard(opts: {
  sceneRef: MutableRefObject<CanvasScene | null>;
  tab: { path: string };
  endpoints?: EndpointTables;
}): CanvasClipboard {
  const { sceneRef, tab, endpoints } = opts;

  const copy = (): void => {
    const scene = sceneRef.current;
    if (!scene) return;
    const snapshot = buildCanvasSnapshot(scene.nodes, scene.edges);
    if (!snapshot) return;
    writeCanvasTyped(CANVAS_NODES_KEY, snapshot);
    void createClipboard(endpoints ?? getViewEndpoints())
      .writeText(plainTextOfDocument(snapshot.doc))
      .catch(() => {});
  };

  const paste = async (): Promise<void> => {
    const scene = sceneRef.current;
    if (!scene) return;
    const snapshot = readCanvasTyped<CanvasClipboardSnapshot>(CANVAS_NODES_KEY);
    if (snapshot && snapshot.v === 1 && snapshot.doc.nodes?.length) {
      const doc = remapSnapshotForPaste(snapshot);
      const xy = mapToXYFlow(doc);
      scene.addNodes(
        xy.nodes.map((n) => ({ ...n, selected: true })),
        xy.edges,
      );
      return;
    }
    const payload = await readPastePayload(null, createOsReader(endpoints));
    await routeExternalContent(externalFromPastePayload(payload), {
      scene,
      tab,
      endpoints,
    });
  };

  return { copy, paste };
}
