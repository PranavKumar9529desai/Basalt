/**
 * @workspace/views/react — explicit React hooks and preview components entry.
 *
 * Pure contracts and helpers live on `@workspace/views` and
 * `@workspace/views/contracts`; this entry is the only React-bearing surface.
 */

export { useViewServices } from "./services/useViewServices";
export { usePickerServices } from "./services/usePickerServices";

export {
  stableDocumentFingerprint,
  useCachedPreview,
  useDocumentLease,
  useDocumentModel,
  useParsedPreview,
  type DocumentCasExpectation,
  type DocumentLeaseHandle,
  type DocumentWithRev,
  type ParsedPreviewState,
  type CachedPreviewOptions,
  type CachedPreviewResult,
  type UseDocumentLeaseOptions,
  type UseDocumentModelOptions,
} from "./hooks/index";

export {
  DocumentPreview,
  type DocumentPreviewFocus,
  type DocumentPreviewMarkdownProps,
  type DocumentPreviewProps,
} from "./components/DocumentPreview";

export {
  PreviewFrame,
  type PreviewFrameProps,
} from "./components/PreviewFrame";

export { DocumentConflictBanner } from "./components/DocumentConflictBanner";

export {
  LeafHistoryControls,
  type LeafHistoryControlsProps,
} from "./components/LeafHistoryControls";
