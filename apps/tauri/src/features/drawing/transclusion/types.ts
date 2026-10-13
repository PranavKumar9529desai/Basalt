import type { ExcalidrawElementStub } from "../types";

/**
 * Matches Obsidian markdown embed syntax:
 * - `![[note]]`
 * - `![[folder/note.md#Heading]]`
 * - `![[note#^blockid|Alias]]`
 */
export const DRAWING_TRANSCLUSION_RE =
  /!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|[^\]]+)?\]\]/;

/** Prefix supported on `element.link` for explicit note transclusions. */
export const DRAWING_TRANSCLUSION_LINK_PREFIX = "basalt://transclude/" as const;

export const DEFAULT_TRANSCLUSION_WIDTH = 320;
export const DEFAULT_TRANSCLUSION_HEIGHT = 220;

export interface TransclusionRef {
  notePath: string;
  subpath?: string;
}

export interface TransclusionFrame extends TransclusionRef {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CreateTransclusionFrameInput extends TransclusionRef {
  id?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

/**
 * Parse a `![[note#subpath]]` or `basalt://transclude/note#subpath` string
 * into a structured `{ notePath, subpath? }` reference.
 */
export function parseTransclusionRef(raw: string): TransclusionRef | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const trimmed = raw.trim();

  if (trimmed.startsWith(DRAWING_TRANSCLUSION_LINK_PREFIX)) {
    const rest = trimmed.slice(DRAWING_TRANSCLUSION_LINK_PREFIX.length).trim();
    if (!rest) return null;
    const hashIdx = rest.indexOf("#");
    if (hashIdx === -1) {
      return { notePath: rest };
    }
    const notePath = rest.slice(0, hashIdx).trim();
    const subpath = rest.slice(hashIdx + 1).trim();
    if (!notePath) return null;
    return subpath ? { notePath, subpath } : { notePath };
  }

  const match = DRAWING_TRANSCLUSION_RE.exec(trimmed);
  if (!match) return null;
  const notePath = match[1]?.trim() ?? "";
  if (!notePath) return null;
  const subpath = match[2]?.trim();
  return subpath ? { notePath, subpath } : { notePath };
}

/**
 * Format a `{ notePath, subpath? }` reference as an Obsidian `![[...]]` embed
 * string so Obsidian's Excalidraw plugin recognizes the link cleanly.
 */
export function formatTransclusionLink(ref: TransclusionRef): string {
  const notePath = ref.notePath.trim();
  const subpath = ref.subpath?.trim();
  return subpath ? `![[${notePath}#${subpath}]]` : `![[${notePath}]]`;
}

function readCustomTransclusion(
  el: ExcalidrawElementStub,
): TransclusionRef | null {
  const customData = el.customData as
    | { transclusion?: { notePath?: unknown; subpath?: unknown } }
    | undefined;
  const tr = customData?.transclusion;
  if (!tr || typeof tr.notePath !== "string") return null;
  const notePath = tr.notePath.trim();
  if (!notePath) return null;
  const subpath =
    typeof tr.subpath === "string" && tr.subpath.trim().length > 0
      ? tr.subpath.trim()
      : undefined;
  return subpath ? { notePath, subpath } : { notePath };
}

/**
 * Extract all active (non-deleted) note transclusion frames from an Excalidraw
 * scene's elements array.
 */
export function extractTransclusionFrames(
  elements: readonly ExcalidrawElementStub[],
): TransclusionFrame[] {
  const frames: TransclusionFrame[] = [];
  for (const el of elements) {
    if (el.isDeleted) continue;

    const fromCustom = readCustomTransclusion(el);
    const fromLink =
      !fromCustom && typeof el.link === "string"
        ? parseTransclusionRef(el.link)
        : null;
    const fromText =
      !fromCustom &&
      !fromLink &&
      el.type === "text" &&
      typeof el.text === "string"
        ? parseTransclusionRef(el.text)
        : null;

    const ref = fromCustom ?? fromLink ?? fromText;
    if (!ref) continue;

    frames.push({
      id: el.id,
      notePath: ref.notePath,
      ...(ref.subpath ? { subpath: ref.subpath } : {}),
      x: Number.isFinite(el.x) ? el.x : 0,
      y: Number.isFinite(el.y) ? el.y : 0,
      width:
        Number.isFinite(el.width) && el.width >= 120
          ? el.width
          : DEFAULT_TRANSCLUSION_WIDTH,
      height:
        Number.isFinite(el.height) && el.height >= 80
          ? el.height
          : DEFAULT_TRANSCLUSION_HEIGHT,
    });
  }
  return frames;
}

/**
 * Create an Obsidian-compatible Excalidraw rectangle element carrying note
 * transclusion metadata in `link` (`![[notePath#subpath]]`) and `customData`.
 *
 * When opened in Obsidian, the element renders as a standard rectangle with a
 * valid `![[...]]` link rather than corrupting the scene JSON.
 */
export function createTransclusionFrameElement(
  input: CreateTransclusionFrameInput,
): ExcalidrawElementStub {
  const notePath = input.notePath.trim();
  const subpath = input.subpath?.trim() || undefined;
  const width = input.width ?? DEFAULT_TRANSCLUSION_WIDTH;
  const height = input.height ?? DEFAULT_TRANSCLUSION_HEIGHT;
  const link = formatTransclusionLink({ notePath, subpath });

  return {
    id: input.id ?? crypto.randomUUID(),
    type: "rectangle",
    x: input.x,
    y: input.y,
    width,
    height,
    angle: 0,
    strokeColor: "#64748b",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: { type: 3 },
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link,
    locked: false,
    customData: {
      transclusion: {
        notePath,
        ...(subpath ? { subpath } : {}),
      },
    },
  };
}
