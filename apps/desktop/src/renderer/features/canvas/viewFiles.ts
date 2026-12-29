import { expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  classifyMediaExtension,
  extensionOf,
  stemOf,
} from "@workspace/ui";
import type {
  CanvasFileLoadResult,
  CanvasNodeRendererOptions,
} from "./render/nodeRenderer";
import type { CanvasNode } from "./types";
import type { CanvasNativeViewServices } from "./viewTypes";

type FileNode = Extract<CanvasNode, { type: "file" }>;
type LinkNode = Extract<CanvasNode, { type: "link" }>;

export async function loadCanvasFileNode(
  node: FileNode,
  services: CanvasNativeViewServices,
  tabPath: string,
  queries: EndpointTables["queries"] | undefined,
): Promise<CanvasFileLoadResult> {
  const filePath = node.file;
  if (!filePath) return { kind: "unsupported", name: "Untitled" };
  const resolved = services.findLinkTarget?.(filePath, tabPath);
  if (resolved?.type === "folder") {
    return { kind: "folder", name: resolved.name };
  }
  const ext = extensionOf(filePath);
  const media = classifyMediaExtension(ext);
  const targetPath =
    resolved?.type === "note" || resolved?.type === "asset"
      ? resolved.path
      : filePath;

  if (
    media === "image" ||
    media === "video" ||
    media === "audio" ||
    media === "pdf"
  ) {
    const url = services.resolveAsset?.(targetPath, tabPath) ?? null;
    if (!url) {
      return { kind: "unsupported", name: stemOf(filePath) || filePath };
    }
    return {
      kind: "media",
      mediaType: media,
      url,
      name: stemOf(filePath) || filePath,
    };
  }

  const isMarkdown = ext === "md" || ext === "" || media === "other";
  if (!isMarkdown) {
    return { kind: "unsupported", name: stemOf(filePath) || filePath };
  }

  try {
    let content: string;
    if (queries && typeof queries.open_note === "function") {
      content = await queries.open_note({ path: targetPath }).then(expectSuccess);
    } else if (services.readPreviewText) {
      content = await services.readPreviewText(targetPath);
    } else {
      throw new Error("Canvas endpoints unavailable");
    }
    return {
      kind: "markdown",
      content,
      name: stemOf(filePath) || filePath,
    };
  } catch (error) {
    return { kind: "error", message: String(error) };
  }
}

export function openCanvasFileNode(
  node: FileNode,
  services: CanvasNativeViewServices,
  tabPath: string,
): void {
  const resolved = services.findLinkTarget?.(node.file, tabPath);
  if (resolved?.type === "folder") {
    services.revealFolder?.(resolved.path);
    return;
  }
  const target =
    resolved?.type === "note" || resolved?.type === "asset"
      ? resolved.path
      : node.file;
  void services.openNote?.(target).catch(() => null);
}

export function openCanvasLinkNode(node: LinkNode): void {
  const url = node.url.trim();
  if (!url || url === "https://" || url === "http://") return;
  window.open(url, "_blank", "noopener,noreferrer");
}

export function createCanvasNodeRendererOptions(
  services: CanvasNativeViewServices,
  tabPath: string,
  queries: EndpointTables["queries"] | undefined,
  hooks: Pick<
    CanvasNodeRendererOptions,
    | "onAutoResize"
    | "onTextCommit"
    | "onUrlCommit"
    | "onGroupLabelCommit"
    | "onEditingChange"
  >,
): CanvasNodeRendererOptions {
  return {
    loadFile: (node) => loadCanvasFileNode(node, services, tabPath, queries),
    resolveAsset: (path) =>
      services.resolveAsset?.(path, tabPath) ?? path,
    onOpenFile: (node) => openCanvasFileNode(node, services, tabPath),
    onOpenUrl: (node) => openCanvasLinkNode(node),
    ...hooks,
  };
}
