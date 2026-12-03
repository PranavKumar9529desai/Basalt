import {
  assetSurface,
  classifyMediaExtension,
  extensionOf,
  isMarkdownPath,
} from "@workspace/ui";
import { viewRegistry } from "@workspace/views";

export type AssetBadgeKind =
  | "pdf"
  | "canvas"
  | "base"
  | "image"
  | "asset"
  | "file";

export interface AssetBadgeDescriptor {
  kind: AssetBadgeKind;
  /** Uppercase file extension shown inside the badge. */
  label: string;
}

export type AssetPreviewDescriptor =
  | { kind: "image"; label: string }
  | { kind: "badge"; badge: AssetBadgeDescriptor };

export function assetExtensionLabel(path: string): string {
  return extensionOf(path).toUpperCase() || "FILE";
}

/** Extensions the renderer can decode and display inline. */
export function isImagePreviewPath(path: string): boolean {
  const ext = extensionOf(path).toLowerCase();
  return (
    classifyMediaExtension(ext) === "image" && assetSurface(ext) === "in-app"
  );
}

function badge(kind: AssetBadgeKind, path: string): AssetPreviewDescriptor {
  return { kind: "badge", badge: { kind, label: assetExtensionLabel(path) } };
}

/**
 * Classify a card's non-Markdown preview by the leaf itself.
 *
 * The binary asset view claims every in-app asset extension, so
 * `viewRegistry.viewTypeForPath` answers "asset" for images and PDFs. Cards
 * need the concrete leaf kind to choose a thumbnail or a typed badge.
 * Registered rich views (canvas, kanban, drawing, calendar) keep their previews.
 */
export function assetPreviewForPath(
  path: string,
): AssetPreviewDescriptor | null {
  if (isImagePreviewPath(path)) {
    return { kind: "image", label: assetExtensionLabel(path) };
  }

  const ext = extensionOf(path).toLowerCase();
  if (ext === "pdf") return badge("pdf", path);
  if (ext === "base") return badge("base", path);

  const registered = viewRegistry.viewTypeForPath(path);
  if (registered && registered !== "asset") return null;
  if (ext === "canvas") return badge("canvas", path);
  if (!registered && isMarkdownPath(path)) return null;

  return badge(extensionOf(path) ? "asset" : "file", path);
}
