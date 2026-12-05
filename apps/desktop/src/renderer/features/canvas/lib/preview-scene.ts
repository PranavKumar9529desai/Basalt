import { splitLeadingFrontmatter } from "@workspace/editor/pure";
import { classifyMediaExtension, extensionOf, stemOf } from "@workspace/ui";
import { basename } from "@workspace/utils";
import { createCanvasBezier } from "./bezier";
import { resolveCanvasColor } from "./colors";
import type { CanvasDocument, CanvasNode, Side } from "../types";

/** Handle diameter in `nodes/CardHandles.tsx` (`w-3.5`). */
const CANVAS_HANDLE_SIZE_PX = 14;

/** Half a handle: React Flow anchors edges at the handle's outer edge. */
export const CANVAS_EDGE_ANCHOR_OFFSET = CANVAS_HANDLE_SIZE_PX / 2;

/** Canvases larger than this threshold switch to simplified card silhouettes. */
export const LARGE_CANVAS_NODE_THRESHOLD = 80;

const MAX_TEXT_LINES = 10;
const GROUP_LABEL_HEADROOM = 28;
const COMPACT_MAX_NOTE_FETCHES = 4;
const FULL_MAX_NOTE_FETCHES = 10;
const MIN_LEGIBLE_CARD_WIDTH_PX = 48;
const MIN_LEGIBLE_CARD_HEIGHT_PX = 36;
const BORDER = "var(--sat-layout-border)";
const ACCENT = "var(--sat-accent-fill)";

export type CanvasTextLineKind = "heading" | "task" | "bullet" | "quote" | "text";

export interface CanvasTextLine {
  kind: CanvasTextLineKind;
  text: string;
  checked?: boolean;
}

export type CanvasFileMediaKind =
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "note"
  | "other";

export interface CanvasPreviewGroup {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  borderColor: string;
  focused: boolean;
}

interface CanvasPreviewCardBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  borderColor: string;
  focused: boolean;
}

export interface CanvasPreviewTextCard extends CanvasPreviewCardBase {
  kind: "text";
  lines: CanvasTextLine[];
}

export interface CanvasPreviewFileCard extends CanvasPreviewCardBase {
  kind: "file";
  file: string;
  stem: string;
  subpath?: string;
  mediaKind: CanvasFileMediaKind;
}

export interface CanvasPreviewLinkCard extends CanvasPreviewCardBase {
  kind: "link";
  url: string;
  domain: string;
  path: string;
}

export type CanvasPreviewCard =
  | CanvasPreviewTextCard
  | CanvasPreviewFileCard
  | CanvasPreviewLinkCard;

export interface CanvasPreviewEdge {
  id: string;
  d: string;
  stroke: string;
  strokeWidth: number;
  fromMarkerId: string | null;
  toMarkerId: string | null;
  label?: string;
  labelX: number;
  labelY: number;
}

export interface CanvasPreviewMarker {
  id: string;
  color: string;
}

export interface CanvasPreviewScene {
  bounds: { minX: number; minY: number; width: number; height: number };
  scale: number;
  simplified: boolean;
  groups: CanvasPreviewGroup[];
  cards: CanvasPreviewCard[];
  edges: CanvasPreviewEdge[];
  markers: CanvasPreviewMarker[];
  cardsCount: number;
  connectionsCount: number;
}

export interface CanvasPreviewSceneOptions {
  /** Target box in screen px (the pane's measured content box). */
  width: number;
  height: number;
  /** Node id to ring — the entity a search hit or selection points at. */
  focusId?: string | null;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function nodeWidth(node: CanvasNode): number {
  return Math.max(1, node.width);
}

function nodeHeight(node: CanvasNode): number {
  return Math.max(1, node.height);
}

function anchor(node: CanvasNode, side: Side): { x: number; y: number } {
  const o = CANVAS_EDGE_ANCHOR_OFFSET;
  const w = nodeWidth(node);
  const h = nodeHeight(node);
  switch (side) {
    case "left":
      return { x: node.x - o, y: node.y + h / 2 };
    case "right":
      return { x: node.x + w + o, y: node.y + h / 2 };
    case "top":
      return { x: node.x + w / 2, y: node.y - o };
    case "bottom":
      return { x: node.x + w / 2, y: node.y + h + o };
  }
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__|~~|\*|_)(.*?)\1/g, "$2")
    .trim();
}

/** Classify raw markdown text into structured preview lines without an HTML parser. */
export function classifyCanvasTextLines(
  text: string,
  maxLines = MAX_TEXT_LINES,
): CanvasTextLine[] {
  const { body } = splitLeadingFrontmatter(text);
  const result: CanvasTextLine[] = [];
  for (const rawLine of body.split("\n")) {
    if (result.length >= maxLines) break;
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const cleaned = stripInlineMarkdown(headingMatch[2]!);
      if (cleaned) {
        result.push({
          kind: "heading",
          text: cleaned,
        });
      }
      continue;
    }

    const taskMatch = /^[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
    if (taskMatch) {
      const cleaned = stripInlineMarkdown(taskMatch[2]!);
      if (cleaned) {
        result.push({
          kind: "task",
          checked: taskMatch[1] !== " ",
          text: cleaned,
        });
      }
      continue;
    }

    const bulletMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      const cleaned = stripInlineMarkdown(bulletMatch[1]!);
      if (cleaned) {
        result.push({ kind: "bullet", text: cleaned });
      }
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      const cleaned = stripInlineMarkdown(quoteMatch[1]!);
      if (cleaned) {
        result.push({ kind: "quote", text: cleaned });
      }
      continue;
    }

    const cleaned = stripInlineMarkdown(trimmed);
    if (cleaned) {
      result.push({ kind: "text", text: cleaned });
    }
  }
  return result;
}

function classifyFileKind(filePath: string): CanvasFileMediaKind {
  const ext = extensionOf(filePath);
  const media = classifyMediaExtension(ext);
  if (media === "image" || media === "video" || media === "audio" || media === "pdf") {
    return media;
  }
  if (ext === "md" || ext === "") return "note";
  return "other";
}

function parseLinkParts(rawUrl: string): { domain: string; path: string } {
  try {
    const parsed = new URL(rawUrl);
    const domain = parsed.hostname.replace(/^www\./, "") || rawUrl;
    const path = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
    return { domain, path };
  } catch {
    const clean = rawUrl.replace(/^https?:\/\//i, "");
    const slashIndex = clean.indexOf("/");
    if (slashIndex === -1) return { domain: clean || rawUrl, path: "" };
    return {
      domain: clean.slice(0, slashIndex),
      path: clean.slice(slashIndex),
    };
  }
}

/** Display label for a canvas node, shared by search focus and callout bars. */
export function canvasNodeLabel(node: CanvasNode, maxChars?: number): string {
  const label =
    node.type === "text"
      ? node.text.trim()
      : node.type === "file"
        ? basename(node.file) || node.file
        : node.type === "link"
          ? node.url
          : (node.label ?? "");
  if (maxChars === undefined || label.length <= maxChars) return label;
  return `${label.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Extracts `(x, y)` pairs from `createCanvasBezier` SVG path commands (`M`/`L`/`Q`/`C`). */
const PATH_COORD_RE = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;

function expandBoundsFromPath(
  d: string,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): void {
  PATH_COORD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PATH_COORD_RE.exec(d)) !== null) {
    const x = Number.parseFloat(match[1]!);
    const y = Number.parseFloat(match[2]!);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < bounds.minX) bounds.minX = x;
      if (y < bounds.minY) bounds.minY = y;
      if (x > bounds.maxX) bounds.maxX = x;
      if (y > bounds.maxY) bounds.maxY = y;
    }
  }
}

/**
 * Build a semantic, fitted scene for a canvas document.
 *
 * Returns `null` for empty documents — callers render their own empty state.
 */
export function buildCanvasPreviewScene(
  doc: CanvasDocument | null | undefined,
  options: CanvasPreviewSceneOptions,
): CanvasPreviewScene | null {
  const nodes = doc?.nodes ?? [];
  if (nodes.length === 0) return null;

  const simplified = nodes.length > LARGE_CANVAS_NODE_THRESHOLD;
  const obstacles = nodes.map((node) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    width: nodeWidth(node),
    height: nodeHeight(node),
  }));

  const rawEdges = (doc?.edges ?? []).flatMap((edge) => {
    const from = nodes.find((n) => n.id === edge.fromNode);
    const to = nodes.find((n) => n.id === edge.toNode);
    if (!from || !to) return [];
    const fromSide = edge.fromSide ?? "right";
    const toSide = edge.toSide ?? "left";
    const stroke = resolveCanvasColor(edge.color, ACCENT);
    const { path, labelX, labelY } = createCanvasBezier(
      { id: from.id, point: anchor(from, fromSide), side: fromSide },
      { id: to.id, point: anchor(to, toSide), side: toSide },
      obstacles,
    );
    return [
      {
        id: edge.id,
        d: path,
        stroke,
        fromArrow: edge.fromEnd === "arrow",
        toArrow: (edge.toEnd ?? "arrow") === "arrow",
        label: edge.label?.trim() || undefined,
        labelX: round(labelX),
        labelY: round(labelY),
      },
    ];
  });

  const bounds = {
    minX: Math.min(...nodes.map((n) => n.x)),
    minY: Math.min(
      ...nodes.map((n) =>
        n.type === "group" && n.label ? n.y - GROUP_LABEL_HEADROOM : n.y,
      ),
    ),
    maxX: Math.max(...nodes.map((n) => n.x + nodeWidth(n))),
    maxY: Math.max(...nodes.map((n) => n.y + nodeHeight(n))),
  };
  for (const edge of rawEdges) {
    expandBoundsFromPath(edge.d, bounds);
  }

  const rawWidth = Math.max(1, bounds.maxX - bounds.minX);
  const rawHeight = Math.max(1, bounds.maxY - bounds.minY);
  const pad = Math.max(16, Math.max(rawWidth, rawHeight) * 0.03);

  const sceneBounds = {
    minX: round(bounds.minX - pad),
    minY: round(bounds.minY - pad),
    width: round(rawWidth + pad * 2),
    height: round(rawHeight + pad * 2),
  };
  const scale = Math.min(
    Math.max(1, options.width) / sceneBounds.width,
    Math.max(1, options.height) / sceneBounds.height,
  );

  const markers: CanvasPreviewMarker[] = [];
  const markerFor = (color: string): string => {
    const existing = markers.find((m) => m.color === color);
    if (existing) return existing.id;
    const id = `canvas-arrow-${markers.length}`;
    markers.push({ id, color });
    return id;
  };

  const groups: CanvasPreviewGroup[] = [];
  const cards: CanvasPreviewCard[] = [];

  for (const node of nodes) {
    const borderColor = node.color ? resolveCanvasColor(node.color, BORDER) : BORDER;
    const focused = options.focusId === node.id;

    if (node.type === "group") {
      groups.push({
        id: node.id,
        x: round(node.x),
        y: round(node.y),
        width: round(nodeWidth(node)),
        height: round(nodeHeight(node)),
        label: node.label?.trim() ?? "",
        borderColor: node.color ? borderColor : ACCENT,
        focused,
      });
      continue;
    }

    const base: CanvasPreviewCardBase = {
      id: node.id,
      x: round(node.x),
      y: round(node.y),
      width: round(nodeWidth(node)),
      height: round(nodeHeight(node)),
      borderColor,
      focused,
    };

    if (node.type === "text") {
      cards.push({
        ...base,
        kind: "text",
        lines: classifyCanvasTextLines(node.text, simplified ? 1 : MAX_TEXT_LINES),
      });
    } else if (node.type === "file") {
      cards.push({
        ...base,
        kind: "file",
        file: node.file,
        stem: stemOf(node.file) || basename(node.file) || node.file,
        subpath: node.subpath,
        mediaKind: classifyFileKind(node.file),
      });
    } else {
      const { domain, path } = parseLinkParts(node.url);
      cards.push({
        ...base,
        kind: "link",
        url: node.url,
        domain,
        path,
      });
    }
  }

  const strokeWidth = round(Math.max(1.5, 2 / Math.max(scale, 0.05)));
  const edges: CanvasPreviewEdge[] = rawEdges.map((edge) => ({
    id: edge.id,
    d: edge.d,
    stroke: edge.stroke,
    strokeWidth,
    fromMarkerId: edge.fromArrow ? markerFor(edge.stroke) : null,
    toMarkerId: edge.toArrow ? markerFor(edge.stroke) : null,
    label: edge.label,
    labelX: edge.labelX,
    labelY: edge.labelY,
  }));

  return {
    bounds: sceneBounds,
    scale,
    simplified,
    groups,
    cards,
    edges,
    markers,
    cardsCount: cards.length,
    connectionsCount: edges.length,
  };
}

export interface CanvasNoteTarget {
  file: string;
  resolvedPath: string;
}

/**
 * Select the most legible `.md` `file` cards in a scene for bounded preview
 * loading. Skips simplified (`> 80` node) canvases and tiny illegible boxes.
 */
export function selectCanvasNoteTargets(
  scene: CanvasPreviewScene,
  variant: "compact" | "full",
  resolvePath: (filePath: string) => string | null,
): CanvasNoteTarget[] {
  if (scene.simplified) return [];
  const cap =
    variant === "compact" ? COMPACT_MAX_NOTE_FETCHES : FULL_MAX_NOTE_FETCHES;

  const candidates = scene.cards
    .filter(
      (card): card is CanvasPreviewFileCard =>
        card.kind === "file" &&
        card.mediaKind === "note" &&
        card.width * scene.scale >= MIN_LEGIBLE_CARD_WIDTH_PX &&
        card.height * scene.scale >= MIN_LEGIBLE_CARD_HEIGHT_PX,
    )
    .sort((a, b) => b.width * b.height - a.width * a.height);

  const seen = new Set<string>();
  const targets: CanvasNoteTarget[] = [];
  for (const card of candidates) {
    if (targets.length >= cap) break;
    if (seen.has(card.file)) continue;
    const resolvedPath = resolvePath(card.file);
    if (!resolvedPath) continue;
    seen.add(card.file);
    targets.push({ file: card.file, resolvedPath });
  }
  return targets;
}
