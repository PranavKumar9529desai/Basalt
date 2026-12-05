import {
  isBasePath,
  isCanvasPath,
  isDrawingPath,
  isMarkdownPath,
} from "@workspace/utils";
import type { RecoveryVersion } from "../types";

const RPC_WRAPPER = /^(?:Error invoking remote method '[^']*':\s*)?(?:Error:\s*)*/;

/** True when `path` is a UTF-8 text leaf supported by File Recovery. */
export function isRecoveryTextLeaf(path: string): boolean {
  return (
    isMarkdownPath(path) ||
    isCanvasPath(path) ||
    isDrawingPath(path) ||
    isBasePath(path)
  );
}

/** Leaf badge shown for non-Markdown recovery leaves. */
export function recoveryFileBadge(path: string): string | null {
  if (isCanvasPath(path)) return "canvas";
  if (isDrawingPath(path)) return "excalidraw";
  if (isBasePath(path)) return "base";
  return null;
}

/**
 * Merge live vault suggestions with paths known to File Recovery so `.base`
 * assets and deleted text leaves stay searchable alongside active notes.
 */
export function mergeRecoveryFiles(
  suggested: string[],
  recoveryPaths: string[],
  query: string,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const path of suggested) {
    if (!isRecoveryTextLeaf(path) || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  const needle = query.trim().toLowerCase();
  const extra = recoveryPaths
    .filter(
      (path) =>
        isRecoveryTextLeaf(path) &&
        !seen.has(path) &&
        (needle === "" || path.toLowerCase().includes(needle)),
    )
    .sort((a, b) => a.localeCompare(b));
  for (const path of extra) {
    if (seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

/** The host wraps IPC failures twice; the dialog shows the sentence, not the plumbing. */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const stripped = raw.replace(RPC_WRAPPER, "").trim();
  return stripped.length > 0 ? stripped : raw;
}

/** The version directly behind `timestamp` in a newest-first timeline. */
export function olderVersion(
  versions: RecoveryVersion[],
  timestamp: string | null,
): RecoveryVersion | null {
  if (!timestamp) return null;
  const index = versions.findIndex((version) => version.timestamp === timestamp);
  return index >= 0 ? (versions[index + 1] ?? null) : null;
}
