import {
  clearDocumentPreviewCache,
  getDocumentPreviewRevision,
  previewCacheKey,
  PreviewLruCache,
  subscribeDocumentPreviewInvalidation,
  truncateMarkdownPreview,
} from "@workspace/views";
import type { BaseRow } from "../types";

export {
  PreviewLruCache,
  previewCacheKey,
  truncateMarkdownPreview,
  subscribeDocumentPreviewInvalidation as subscribePreviewInvalidation,
  clearDocumentPreviewCache as clearCardPreviewCaches,
};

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

export function previewVersionFor(row: BaseRow): string {
  return `${extractRowMtime(row, 0)}:${getDocumentPreviewRevision(row.path)}`;
}
