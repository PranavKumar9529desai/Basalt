import type { FolderViewEntry } from "../types";

export function previewVersionFor(entry: Pick<FolderViewEntry, "path" | "modified_ms">): string {
  return entry.modified_ms != null ? String(entry.modified_ms) : entry.path;
}

export function previewVersionForPath(path: string): string {
  return path;
}
