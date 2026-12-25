import { splitLeadingFrontmatter } from "@workspace/editor/pure";
import {
  assetSurface,
  classifyMediaExtension,
  extensionOf,
  isMarkdownPath,
} from "@workspace/ui";
import { getViewServices } from "../services/index";
import type { DocumentKind } from "../types/entry";
import type { ViewServices } from "../types/services";

export const DEFAULT_PREVIEW_TRUNCATE_LINES = 36;
export const DEFAULT_PREVIEW_TRUNCATE_CHARS = 4000;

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

export type PreviewEntryClassification =
  | { kind: "document"; viewType: string }
  | { kind: "image"; label: string }
  | { kind: "badge"; badge: AssetBadgeDescriptor };

export interface LoadedDocumentPreview {
  viewType: string;
  rawContent: string;
  truncatedBody: string;
  isEmpty: boolean;
}

export class PreviewLruCache<V> {
  private readonly map = new Map<string, V>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = Math.max(1, limit);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    if (!this.map.has(key)) return undefined;
    const hit = this.map.get(key) as V;
    // Promote on hit so eviction removes the least-recently-used entry.
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.limit) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  invalidatePath(path: string): void {
    const prefix = `${path}\0`;
    for (const key of this.map.keys()) {
      if (key.startsWith(prefix)) this.map.delete(key);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export function previewCacheKey(
  path: string,
  version: string | number | undefined,
): string {
  return `${path}\0${version ?? ""}`;
}

function extensionLabel(path: string): string {
  return extensionOf(path).toUpperCase() || "FILE";
}

function badge(kind: AssetBadgeKind, path: string): PreviewEntryClassification {
  return { kind: "badge", badge: { kind, label: extensionLabel(path) } };
}

/**
 * Single classification authority for any vault path across all preview surfaces.
 *
 * Registered rich views (drawing, canvas, kanban, calendar) and `leafKind`
 * take precedence; binary images and non-text assets map to image or
 * typed badge descriptors without firing text-loading IPCs.
 */
export function classifyPreviewEntry(
  path: string,
  leafKind?: DocumentKind | null,
): PreviewEntryClassification {
  if (leafKind && leafKind !== "markdown") {
    return { kind: "document", viewType: leafKind };
  }

  const ext = extensionOf(path).toLowerCase();
  if (classifyMediaExtension(ext) === "image" && assetSurface(ext) === "in-app") {
    return { kind: "image", label: extensionLabel(path) };
  }
  if (ext === "pdf") return badge("pdf", path);
  if (ext === "base") return badge("base", path);

  const registered = getViewServices()?.views?.viewTypeForPath(path) ?? null;
  if (registered && registered !== "asset") {
    return { kind: "document", viewType: registered };
  }
  if (leafKind) {
    return { kind: "document", viewType: leafKind };
  }
  if (ext === "canvas") return badge("canvas", path);
  if (isMarkdownPath(path)) {
    return { kind: "document", viewType: "markdown" };
  }
  return badge(ext ? "asset" : "file", path);
}

/** Strip YAML frontmatter and slice the first ~36 leading lines for compact markdown previews. */
export function truncateMarkdownPreview(
  rawContent: string,
  maxLines = DEFAULT_PREVIEW_TRUNCATE_LINES,
  maxChars = DEFAULT_PREVIEW_TRUNCATE_CHARS,
): { isEmpty: boolean; slice: string } {
  const { body } = splitLeadingFrontmatter(rawContent);
  const trimmedLeading = body.replace(/^(?:\r?\n)+/, "");
  if (trimmedLeading.trim() === "") {
    return { isEmpty: true, slice: "" };
  }

  const lines: string[] = [];
  let start = 0;
  let totalChars = 0;
  while (start < trimmedLeading.length && lines.length < maxLines) {
    const nl = trimmedLeading.indexOf("\n", start);
    const end = nl === -1 ? trimmedLeading.length : nl;
    const rawLine = trimmedLeading.slice(start, end);
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const nextChars = totalChars + (lines.length > 0 ? 1 : 0) + line.length;
    if (nextChars > maxChars) {
      const remaining = maxChars - totalChars - (lines.length > 0 ? 1 : 0);
      if (remaining > 0) lines.push(line.slice(0, remaining));
      break;
    }
    lines.push(line);
    totalChars = nextChars;
    if (nl === -1) break;
    start = nl + 1;
  }

  const slice = lines.join("\n");
  return slice.trim() === "" ? { isEmpty: true, slice: "" } : { isEmpty: false, slice };
}

export function subscribeDocumentPreviewInvalidation(_listener: () => void): () => void {
  return () => {};
}

export function getDocumentPreviewRevision(_path: string): string {
  return "0:0";
}

export function getCachedDocumentPreview(
  _key: string,
): LoadedDocumentPreview | undefined {
  return undefined;
}

export function getCachedParsedPreview<T>(_key: string): T | undefined {
  return undefined;
}

export function setCachedParsedPreview<T>(_key: string, _value: T): void {}

export function clearDocumentPreviewCache(): void {}

export function buildLoadedPreview(
  viewType: string,
  rawContent: string,
): LoadedDocumentPreview {
  if (viewType === "drawing") {
    return { viewType, rawContent: "", truncatedBody: "", isEmpty: false };
  }
  const truncated =
    viewType === "markdown" ? truncateMarkdownPreview(rawContent) : null;
  const isEmpty = truncated ? truncated.isEmpty : rawContent.trim() === "";
  return {
    viewType,
    rawContent,
    truncatedBody: truncated && !truncated.isEmpty ? truncated.slice : "",
    isEmpty,
  };
}

export interface LoadDocumentPreviewOptions {
  path: string;
  version?: string;
  leafKind?: DocumentKind | null;
  services?: ViewServices | null;
}

export async function loadDocumentPreview({
  path,
  leafKind,
  services = getViewServices(),
}: LoadDocumentPreviewOptions): Promise<LoadedDocumentPreview> {
  const classified = classifyPreviewEntry(path, leafKind);
  const initialKind =
    classified.kind === "document" ? classified.viewType : classified.kind;

  if (classified.kind !== "document" || initialKind === "drawing") {
    return {
      viewType: initialKind,
      rawContent: "",
      truncatedBody: "",
      isEmpty: false,
    };
  }

  const readText = services?.readPreviewText;
  if (!readText) {
    return {
      viewType: initialKind,
      rawContent: "",
      truncatedBody: "",
      isEmpty: true,
    };
  }

  try {
    const needsClassify =
      !leafKind &&
      initialKind === "markdown" &&
      typeof services?.classifyEntry === "function";
    const [rawContent, facts] = await Promise.all([
      readText(path),
      needsClassify
        ? services.classifyEntry!(path).catch(() => null)
        : Promise.resolve(null),
    ]);
    const resolvedKind = facts?.document ?? initialKind;
    return buildLoadedPreview(resolvedKind, rawContent);
  } catch {
    return {
      viewType: initialKind,
      rawContent: "",
      truncatedBody: "",
      isEmpty: true,
    };
  }
}
