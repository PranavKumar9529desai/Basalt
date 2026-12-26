/**
 * Pure preview helpers shared by native preview surfaces (classification,
 * truncation, SVG normalization, focus matching, and trace observation).
 * React-free and DOM-free: safe in any first-party renderer graph.
 */
import {
  assetSurface,
  classifyMediaExtension,
  extensionOf,
  isMarkdownPath,
} from "../index";

export type PreviewAlign = "center" | "top";
export type PreviewFit = "contain" | "cover" | "page" | "fill";
export type PreviewPadding = "none" | "compact" | "comfortable";
export type PreviewSize = { width: number; height: number };
export type PreviewVariant = "compact" | "full";

export type PreviewDocumentKind =
  | "markdown"
  | "canvas"
  | "drawing"
  | "base"
  | "kanban"
  | "calendar"
  | "asset";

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

export interface PreviewViewsLike {
  viewTypeForPath(path: string): string | null;
}

export interface PreviewServicesLike {
  views?: PreviewViewsLike | null;
  readPreviewText?: (path: string) => Promise<string>;
  classifyEntry?: (
    path: string,
  ) => Promise<{ document?: PreviewDocumentKind | null } | null>;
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

function extensionLabel(path: string): string {
  return extensionOf(path).toUpperCase() || "FILE";
}

function badge(kind: AssetBadgeKind, path: string): PreviewEntryClassification {
  return { kind: "badge", badge: { kind, label: extensionLabel(path) } };
}

/** Single classification authority for any vault path across preview surfaces. */
export function classifyPreviewEntry(
  path: string,
  leafKind?: PreviewDocumentKind | null,
  views?: PreviewViewsLike | null,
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

  const registered = views?.viewTypeForPath(path) ?? null;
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

function stripLeadingFrontmatter(rawContent: string): string {
  if (!rawContent.startsWith("---")) return rawContent;
  const firstNewline = rawContent.indexOf("\n");
  if (firstNewline === -1) return rawContent;
  const rest = rawContent.slice(firstNewline + 1);
  const close = rest.search(/^---\s*$/m);
  if (close === -1) return rawContent;
  const afterClose = rest.slice(close).split("\n").slice(1).join("\n");
  return afterClose;
}

/** Strip YAML frontmatter and slice the first ~36 leading lines for compact previews. */
export function truncateMarkdownPreview(
  rawContent: string,
  maxLines = DEFAULT_PREVIEW_TRUNCATE_LINES,
  maxChars = DEFAULT_PREVIEW_TRUNCATE_CHARS,
): { isEmpty: boolean; slice: string } {
  const body = stripLeadingFrontmatter(rawContent);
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
  return slice.trim() === ""
    ? { isEmpty: true, slice: "" }
    : { isEmpty: false, slice };
}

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
  leafKind?: PreviewDocumentKind | null;
  services?: PreviewServicesLike | null;
}

export async function loadDocumentPreview({
  path,
  leafKind,
  services,
}: LoadDocumentPreviewOptions): Promise<LoadedDocumentPreview> {
  const classified = classifyPreviewEntry(path, leafKind, services?.views);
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
        ? services!.classifyEntry!(path).catch(() => null)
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

export interface FocusCandidate {
  id: string;
  fields: string[];
}

export interface FocusTarget {
  matchText?: string | null;
  query?: string | null;
}

function normalizeFocusText(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .replace(/(\.\.\.|…)$/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function pickFocus(
  candidates: readonly FocusCandidate[],
  target: FocusTarget,
): string | null {
  if (candidates.length === 0) return null;
  const matchText = normalizeFocusText(target.matchText);
  const query = normalizeFocusText(target.query);
  if (!matchText && !query) return candidates[0]!.id;

  const matches = (
    candidate: FocusCandidate,
    needle: string,
    exact: boolean,
  ): boolean =>
    needle.length > 0 &&
    candidate.fields.some((field) => {
      const normalized = normalizeFocusText(field);
      return exact ? normalized === needle : normalized.includes(needle);
    });

  for (const exact of [true, false]) {
    const hit =
      candidates.find((candidate) => matches(candidate, matchText, exact)) ??
      candidates.find((candidate) => matches(candidate, query, exact));
    if (hit) return hit.id;
  }
  return null;
}

export interface NormalizedPreviewSvg {
  svgHtml: string;
  intrinsicSize: PreviewSize | null;
}

const ROOT_SVG_TAG_RE = /<svg\b([^>]*?)(\s*\/)?>/i;
const VIEWBOX_RE = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const WIDTH_ATTR_RE = /(?:^|\s)width\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i;
const HEIGHT_ATTR_RE = /(?:^|\s)height\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i;
const STRIP_DIM_ATTRS_RE =
  /\s+(?:width|height|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi;
const STRIP_VIEWBOX_ATTR_RE =
  /\s+viewBox\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi;
const NUMERIC_PX_RE = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i;

function parsePositiveNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = NUMERIC_PX_RE.exec(raw);
  if (!match) return null;
  const value = Number.parseFloat(match[1]!);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseViewBoxSize(raw: string | undefined): PreviewSize | null {
  if (!raw) return null;
  const parts = raw
    .trim()
    .split(/[\s,]+/)
    .map((part) => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const width = parts[2]!;
  const height = parts[3]!;
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

export function normalizePreviewSvg(
  svgHtml: string,
  align: PreviewAlign = "center",
): NormalizedPreviewSvg {
  const tagMatch = ROOT_SVG_TAG_RE.exec(svgHtml);
  if (!tagMatch) {
    return { svgHtml, intrinsicSize: null };
  }

  const rawAttrs = tagMatch[1] ?? "";
  const selfClosing = Boolean(tagMatch[2]);
  const viewBoxMatch = VIEWBOX_RE.exec(rawAttrs);
  const viewBoxValue = viewBoxMatch?.[1] ?? viewBoxMatch?.[2];
  let intrinsicSize = parseViewBoxSize(viewBoxValue);

  let synthesizedViewBox: string | null = null;
  let stripBrokenViewBox = false;
  if (!intrinsicSize) {
    const widthMatch = WIDTH_ATTR_RE.exec(rawAttrs);
    const heightMatch = HEIGHT_ATTR_RE.exec(rawAttrs);
    const width = parsePositiveNumber(
      widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3],
    );
    const height = parsePositiveNumber(
      heightMatch?.[1] ?? heightMatch?.[2] ?? heightMatch?.[3],
    );
    if (width !== null && height !== null) {
      intrinsicSize = { width, height };
      synthesizedViewBox = `0 0 ${width} ${height}`;
      stripBrokenViewBox = Boolean(viewBoxMatch);
    }
  }

  let strippedAttrs = ` ${rawAttrs}`.replace(STRIP_DIM_ATTRS_RE, "");
  if (stripBrokenViewBox) {
    strippedAttrs = strippedAttrs.replace(STRIP_VIEWBOX_ATTR_RE, "");
  }
  strippedAttrs = strippedAttrs.trim();
  const preserveAspectRatio =
    align === "top" ? "xMidYMin meet" : "xMidYMid meet";

  const extraAttrs = [
    synthesizedViewBox ? `viewBox="${synthesizedViewBox}"` : "",
    `preserveAspectRatio="${preserveAspectRatio}"`,
  ]
    .filter(Boolean)
    .join(" ");

  const closing = selfClosing ? " />" : ">";
  const nextTag = strippedAttrs
    ? `<svg ${strippedAttrs} ${extraAttrs}${closing}`
    : `<svg ${extraAttrs}${closing}`;

  const normalized =
    svgHtml.slice(0, tagMatch.index) +
    nextTag +
    svgHtml.slice(tagMatch.index + tagMatch[0].length);

  return {
    svgHtml: normalized,
    intrinsicSize,
  };
}

export type PreviewTraceStage =
  | "load"
  | "parse"
  | "mount"
  | "frame-resize"
  | "settled";

export interface PreviewTraceEvent {
  stage: PreviewTraceStage;
  path: string;
  viewType: string;
  variant: PreviewVariant;
  cached?: boolean;
  durationMs?: number;
  bytes?: number;
  reason?: string;
}

export type PreviewObserver = (event: PreviewTraceEvent) => void;

/** DOM event name for preview trace events; bench sessions subscribe/unsubscribe. */
export const PREVIEW_TRACE_EVENT = "basalt:preview-trace";

/** Subscribe a bench session observer to preview trace events. */
export function subscribePreviewEvents(observer: PreviewObserver): () => void {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") {
    return () => {};
  }
  const handler = (raw: Event): void => {
    const event = (raw as CustomEvent<PreviewTraceEvent>).detail;
    if (event) observer(event);
  };
  window.addEventListener(PREVIEW_TRACE_EVENT, handler);
  return () => window.removeEventListener(PREVIEW_TRACE_EVENT, handler);
}

/** Emit a preview trace event to the current bench-session subscriber (if any). */
export function emitPreviewEvent(event: PreviewTraceEvent): void {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<PreviewTraceEvent>(PREVIEW_TRACE_EVENT, { detail: event }),
  );
}

/** Candidate shape shared by note/asset pickers (type-only contract). */
export type { PickerCandidate } from "./file-picker/types";

/** Canonical candidate sources for file pickers. */
export interface PickerServices {
  /** Notes ranked by the suggest index. */
  searchNotes: (query: string) => Promise<
    import("./file-picker/types").PickerCandidate[]
  >;
  /** Vault assets filtered by asset kind. */
  listAssets: (
    query: string,
    kind?: string,
  ) => Promise<import("./file-picker/types").PickerCandidate[]>;
}
