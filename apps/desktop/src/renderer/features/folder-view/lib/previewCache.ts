import { getDocumentPreviewRevision } from "@workspace/views";
import type { FolderViewEntry } from "../types";

export function previewVersionFor(entry: Pick<FolderViewEntry, "path" | "modified_ms">): string {
  const mtime = entry.modified_ms != null ? String(entry.modified_ms) : "rev";
  return `${mtime}:${getDocumentPreviewRevision(entry.path)}`;
}

export function previewVersionForPath(path: string): string {
  return `rev:${getDocumentPreviewRevision(path)}`;
}
