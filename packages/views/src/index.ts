/**
 * @workspace/views — React-free public API barrel.
 *
 * React hooks and preview React components live on the explicit
 * `@workspace/views/react` entry; pure contracts also live on
 * `@workspace/views/contracts`.
 */

export * from "./contracts";

export {
  DEFAULT_PREVIEW_TRUNCATE_CHARS,
  DEFAULT_PREVIEW_TRUNCATE_LINES,
  PreviewLruCache,
  buildLoadedPreview,
  classifyPreviewEntry,
  clearDocumentPreviewCache,
  getCachedDocumentPreview,
  getDocumentPreviewRevision,
  loadDocumentPreview,
  previewCacheKey,
  subscribeDocumentPreviewInvalidation,
  truncateMarkdownPreview,
  type AssetBadgeDescriptor,
  type AssetBadgeKind,
  type LoadDocumentPreviewOptions,
  type LoadedDocumentPreview,
  type PreviewEntryClassification,
} from "./lib/preview-cache";
