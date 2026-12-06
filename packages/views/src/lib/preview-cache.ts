import { splitLeadingFrontmatter } from "@workspace/editor/pure";
import {
  assetSurface,
  classifyMediaExtension,
  extensionOf,
  isMarkdownPath,
} from "@workspace/ui";
import { viewRegistry } from "../registry/view-registry";
import { getViewServices, subscribeViewServices } from "../services/index";
import { registerPreviewCacheReset } from "./preview-trace";
import type { DocumentKind } from "../types/entry";
import type { ViewServices } from "../types/services";

export const DEFAULT_PREVIEW_TRUNCATE_LINES = 36;
export const DEFAULT_PREVIEW_TRUNCATE_CHARS = 4000;
const CONTENT_CACHE_LIMIT = 200;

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

  const registered = viewRegistry.viewTypeForPath(path);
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

const contentCache = new PreviewLruCache<LoadedDocumentPreview>(CONTENT_CACHE_LIMIT);
const parsedPreviewCache = new PreviewLruCache<unknown>(CONTENT_CACHE_LIMIT);
const inFlightLoads = new Map<string, Promise<LoadedDocumentPreview>>();
const pathRevisions = new Map<string, number>();
let globalCacheEpoch = 0;
let lastVaultPath: string | null | undefined;
let unsubFileChanged: (() => void) | null = null;
let subscribedServices: ViewServices | null = null;
let invalidationInstalled = false;
const invalidationListeners = new Set<() => void>();

function notifyInvalidation(): void {
  for (const listener of invalidationListeners) listener();
}

function bindServicesInvalidation(): void {
  const services = getViewServices();
  if (services === subscribedServices) return;
  unsubFileChanged?.();
  unsubFileChanged = null;
  subscribedServices = services;

  const nextVaultPath = services?.vaultPath ?? null;
  if (lastVaultPath !== undefined && lastVaultPath !== nextVaultPath) {
    clearDocumentPreviewCache();
  }
  lastVaultPath = nextVaultPath;

  if (services?.onFileChanged) {
    unsubFileChanged = services.onFileChanged((batch) => {
      if (batch.truncated) {
        contentCache.clear();
        parsedPreviewCache.clear();
        pathRevisions.clear();
        globalCacheEpoch += 1;
        notifyInvalidation();
        return;
      }
      if (batch.paths.size === 0) return;
      for (const path of batch.paths) {
        contentCache.invalidatePath(path);
        parsedPreviewCache.invalidatePath(path);
        pathRevisions.set(path, (pathRevisions.get(path) ?? 0) + 1);
      }
      notifyInvalidation();
    });
  }
}

export function subscribeDocumentPreviewInvalidation(listener: () => void): () => void {
  if (!invalidationInstalled) {
    invalidationInstalled = true;
    subscribeViewServices(bindServicesInvalidation);
  }
  bindServicesInvalidation();
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

export function getDocumentPreviewRevision(path: string): string {
  return `${pathRevisions.get(path) ?? 0}:${globalCacheEpoch}`;
}

export function getCachedDocumentPreview(
  key: string,
): LoadedDocumentPreview | undefined {
  return contentCache.get(key);
}

export function getCachedParsedPreview<T>(key: string): T | undefined {
  return parsedPreviewCache.get(key) as T | undefined;
}

export function setCachedParsedPreview<T>(key: string, value: T): void {
  parsedPreviewCache.set(key, value);
}

export function clearDocumentPreviewCache(): void {
  contentCache.clear();
  parsedPreviewCache.clear();
  pathRevisions.clear();
  globalCacheEpoch += 1;
}

registerPreviewCacheReset(clearDocumentPreviewCache);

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

export function loadDocumentPreview({
  path,
  version,
  leafKind,
  services = getViewServices(),
}: LoadDocumentPreviewOptions): Promise<LoadedDocumentPreview> {
  const key = previewCacheKey(path, version);
  const cached = contentCache.get(key);
  if (cached) return Promise.resolve(cached);

  const inFlightKey = `${key}\0${leafKind ?? ""}`;
  const existing = inFlightLoads.get(inFlightKey);
  if (existing) return existing;

  const classified = classifyPreviewEntry(path, leafKind);
  const initialKind =
    classified.kind === "document" ? classified.viewType : classified.kind;

  const promise = (async (): Promise<LoadedDocumentPreview> => {
    if (classified.kind !== "document" || initialKind === "drawing") {
      const entry: LoadedDocumentPreview = {
        viewType: initialKind,
        rawContent: "",
        truncatedBody: "",
        isEmpty: false,
      };
      contentCache.set(key, entry);
      return entry;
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
      const entry = buildLoadedPreview(resolvedKind, rawContent);
      contentCache.set(key, entry);
      return entry;
    } catch {
      return {
        viewType: initialKind,
        rawContent: "",
        truncatedBody: "",
        isEmpty: true,
      };
    }
  })().finally(() => {
    inFlightLoads.delete(inFlightKey);
  });

  inFlightLoads.set(inFlightKey, promise);
  return promise;
}
