import {
  isMarkdownPath,
  isCanvasPath,
  isDrawingPath,
  extensionOf,
} from "@workspace/utils/pure";

export type RecentFileType = "md" | "canvas" | "image" | "other";

const IMAGE_EXTENSIONS: Record<string, true> = Object.freeze({
  png: true,
  jpg: true,
  jpeg: true,
  gif: true,
  svg: true,
  webp: true,
  avif: true,
  bmp: true,
});

export interface RecentQuotas {
  md: number;
  canvas: number;
  image: number;
  other: number;
}

export const DEFAULT_RECENT_QUOTAS: RecentQuotas = Object.freeze({
  md: 25,
  canvas: 10,
  image: 10,
  other: 10,
});

export function classifyRecentPath(path: string): RecentFileType {
  if (isCanvasPath(path) || isDrawingPath(path)) return "canvas";
  if (isMarkdownPath(path)) return "md";
  const ext = extensionOf(path);
  if (ext && IMAGE_EXTENSIONS[ext]) return "image";
  return "other";
}

/**
 * Quota-balanced recency engine (Obsidian parity).
 *
 * Prevents non-markdown assets (e.g. 20 images opened during browsing) from
 * evicting recent markdown notes from history.
 */
export function collectRecentPath(
  existingPaths: readonly string[],
  newPath: string,
  quotas: RecentQuotas = DEFAULT_RECENT_QUOTAS,
): string[] {
  if (existingPaths.length > 0 && existingPaths[0] === newPath) {
    return [...existingPaths];
  }

  const remaining: RecentQuotas = { ...quotas };
  const firstType = classifyRecentPath(newPath);
  if (remaining[firstType] > 0) {
    remaining[firstType]--;
  }

  const result: string[] = [newPath];

  for (const p of existingPaths) {
    if (p === newPath) continue;
    const type = classifyRecentPath(p);
    if (remaining[type] > 0) {
      result.push(p);
      remaining[type]--;
    }
  }

  return result;
}
