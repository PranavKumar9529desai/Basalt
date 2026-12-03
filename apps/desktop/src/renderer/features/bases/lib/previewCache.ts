import { splitLeadingFrontmatter } from "@workspace/editor/pure";
import { expectSuccess, queries } from "@workspace/platform";
import { classifyMediaExtension, extensionOf, isMarkdownPath } from "@workspace/ui";
import { getViewServices, subscribeViewServices, viewRegistry } from "@workspace/views";
import type { BaseRow } from "../types";

export const DEFAULT_TRUNCATE_LINES = 36;
export const DEFAULT_TRUNCATE_CHARS = 4000;
const CONTENT_CACHE_LIMIT = 200;

export interface LoadedCardPreview {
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

  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined) return undefined;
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
  mtime: string | number | undefined,
): string {
  return `${path}\0${mtime ?? ""}`;
}

export function extractRowMtime(row: BaseRow, localRevision = 0): string {
  const cell = row.cells["file.mtime"] ?? row.cells.mtime;
  if (cell) {
    if (
      (cell.type === "datetime" || cell.type === "date" || cell.type === "text") &&
      cell.value
    ) {
      return `${cell.value}:${localRevision}`;
    }
    if (cell.type === "number") {
      return `${cell.value}:${localRevision}`;
    }
  }
  return `rev:${localRevision}`;
}

/** Classify a card path into its preview surface without touching binary files via `open_note`. */
export function resolveStaticCardKind(path: string): string {
  const registered = viewRegistry.viewTypeForPath(path);
  if (registered) return registered;
  if (isMarkdownPath(path)) return "markdown";
  const media = classifyMediaExtension(extensionOf(path));
  if (media === "image") return "image";
  if (media !== "other") return "asset";
  return "file";
}

/** Strip YAML frontmatter and slice the first ~36 non-empty leading lines for miniature previews. */
export function truncateMarkdownPreview(
  rawContent: string,
  maxLines = DEFAULT_TRUNCATE_LINES,
  maxChars = DEFAULT_TRUNCATE_CHARS,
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

export const noteContentPreviewCache = new PreviewLruCache<LoadedCardPreview>(
  CONTENT_CACHE_LIMIT,
);
const inFlightPreviewLoads = new Map<string, Promise<LoadedCardPreview>>();
const pathRevisions = new Map<string, number>();
let globalCacheEpoch = 0;
let lastVaultPath: string | null | undefined;
let unsubFileChanged: (() => void) | null = null;
let subscribedServices: ReturnType<typeof getViewServices> | null = null;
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
    clearCardPreviewCaches();
  }
  lastVaultPath = nextVaultPath;

  if (services?.onFileChanged) {
    unsubFileChanged = services.onFileChanged((batch) => {
      if (batch.truncated) {
        noteContentPreviewCache.clear();
        pathRevisions.clear();
        globalCacheEpoch += 1;
        notifyInvalidation();
        return;
      }
      if (batch.paths.size === 0) return;
      for (const path of batch.paths) {
        noteContentPreviewCache.invalidatePath(path);
        pathRevisions.set(path, (pathRevisions.get(path) ?? 0) + 1);
      }
      notifyInvalidation();
    });
  }
}

export function subscribePreviewInvalidation(listener: () => void): () => void {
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

export function previewVersionFor(row: BaseRow): string {
  const rev = pathRevisions.get(row.path) ?? 0;
  return `${extractRowMtime(row, rev)}:${globalCacheEpoch}`;
}

export function getCachedCardPreview(key: string): LoadedCardPreview | undefined {
  return noteContentPreviewCache.get(key);
}

export function clearCardPreviewCaches(): void {
  noteContentPreviewCache.clear();
  pathRevisions.clear();
  globalCacheEpoch += 1;
}

async function resolveDocumentKind(path: string, fallbackKind: string): Promise<string> {
  if (fallbackKind !== "markdown") return fallbackKind;
  const classifyFn = (queries as { classify_entry?: typeof queries.classify_entry }).classify_entry;
  if (typeof classifyFn !== "function") return fallbackKind;
  try {
    const facts = await classifyFn({ path }).then(expectSuccess);
    if (facts.document) return facts.document;
  } catch {
    // Test mocks or unindexed files cleanly fall back to path extension.
  }
  return fallbackKind;
}

export function loadCardPreview(
  path: string,
  mtime: string,
): Promise<LoadedCardPreview> {
  const key = previewCacheKey(path, mtime);
  const cached = noteContentPreviewCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightPreviewLoads.get(key);
  if (existing) return existing;

  const initialKind = resolveStaticCardKind(path);

  const promise = (async (): Promise<LoadedCardPreview> => {
    if (
      initialKind === "drawing" ||
      initialKind === "base" ||
      initialKind === "image" ||
      initialKind === "asset" ||
      initialKind === "file"
    ) {
      const entry: LoadedCardPreview = {
        viewType: initialKind,
        rawContent: "",
        truncatedBody: "",
        isEmpty: false,
      };
      noteContentPreviewCache.set(key, entry);
      return entry;
    }

    const openNoteFn = (queries as { open_note?: typeof queries.open_note }).open_note;
    if (typeof openNoteFn !== "function") {
      return {
        viewType: initialKind,
        rawContent: "",
        truncatedBody: "",
        isEmpty: true,
      };
    }

    try {
      const [rawContent, viewType] = await Promise.all([
        openNoteFn({ path }).then(expectSuccess),
        resolveDocumentKind(path, initialKind),
      ]);
      if (viewType === "drawing") {
        const entry: LoadedCardPreview = {
          viewType,
          rawContent: "",
          truncatedBody: "",
          isEmpty: false,
        };
        noteContentPreviewCache.set(key, entry);
        return entry;
      }
      const truncated = viewType === "markdown" ? truncateMarkdownPreview(rawContent) : null;
      const isEmpty = truncated ? truncated.isEmpty : rawContent.trim() === "";
      const entry: LoadedCardPreview = {
        viewType,
        rawContent,
        truncatedBody: truncated && !truncated.isEmpty ? truncated.slice : "",
        isEmpty,
      };
      noteContentPreviewCache.set(key, entry);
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
    inFlightPreviewLoads.delete(key);
  });

  inFlightPreviewLoads.set(key, promise);
  return promise;
}
