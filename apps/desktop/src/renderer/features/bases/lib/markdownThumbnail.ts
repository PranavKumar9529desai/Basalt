import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions, type LinkTargetKind } from "@workspace/editor";
import {
  emitPreviewEvent,
  PreviewLruCache,
  registerPreviewCacheReset,
} from "@workspace/views";

const EDITOR_STATE_CACHE_LIMIT = 64;
const editorStateCache = new PreviewLruCache<EditorState>(EDITOR_STATE_CACHE_LIMIT);

const THUMBNAIL_EDITOR_THEME = EditorView.theme({
  "&.cm-editor": {
    height: "100%",
    width: "100%",
    backgroundColor: "transparent",
    fontSize: "var(--sat-editor-font-size, 15px)",
    fontFamily: "var(--sat-font-prose, var(--sat-font-sans))",
  },
  ".cm-scroller": {
    overflow: "hidden",
    padding: "20px 24px",
    fontFamily: "inherit",
  },
  ".cm-content": {
    padding: "0",
    width: "100%",
    maxWidth: "100%",
    boxSizing: "border-box",
    overflowX: "hidden",
    marginInline: "0",
  },
  ".cm-line": {
    lineHeight: "var(--sat-editor-line-height, 1.55)",
    maxWidth: "100%",
    overflowWrap: "anywhere",
  },
  ".cm-content .cm-embed-media": {
    display: "flex",
    width: "fit-content",
    maxWidth: "100%",
    marginLeft: "auto",
    marginRight: "auto",
  },
  ".cm-content .cm-embed-media img, .cm-content .cm-embed-media video": {
    maxWidth: "100%",
    height: "auto",
    maxHeight: "480px",
  },
  ".cm-content .cm-embed-media svg": {
    maxWidth: "100%",
    height: "auto",
  },
  ".cm-content .cm-table-widget": {
    maxWidth: "100%",
    overflow: "hidden",
  },
  ".cm-content table": {
    maxWidth: "100%",
  },
  ".cm-content pre": {
    maxWidth: "100%",
    overflow: "hidden",
    whiteSpace: "pre-wrap",
  },
  ".cm-gutters": {
    display: "none",
  },
});

export interface MountMarkdownThumbnailOptions {
  doc: string;
  cacheKey: string;
  resolveAsset?: (target: string) => string | null;
  getDrawingSvg?: (path: string) => Promise<string | null>;
  resolveLinkTargetKind?: (target: string) => LinkTargetKind;
}

export function clearMarkdownThumbnailStateCache(): void {
  editorStateCache.clear();
}

registerPreviewCacheReset(clearMarkdownThumbnailStateCache);

export function invalidateMarkdownThumbnailStatePath(path: string): void {
  editorStateCache.invalidatePath(path);
}

/**
 * Mount a non-interactive read-only CodeMirror thumbnail using `readingExtensions`
 * with `thumbnail: true` (heavy async blocks stubbed, no background IPC).
 */
export function mountMarkdownThumbnail(
  parent: HTMLElement,
  { doc, cacheKey, resolveAsset, getDrawingSvg, resolveLinkTargetKind }: MountMarkdownThumbnailOptions,
): () => void {
  let state = editorStateCache.get(cacheKey);
  const cached = Boolean(state);
  if (!state) {
    state = EditorState.create({
      doc,
      extensions: [
        ...readingExtensions({
          thumbnail: true,
          resolveAsset,
          getDrawingSvg,
          resolveLinkTargetKind,
        }),
        THUMBNAIL_EDITOR_THEME,
      ],
    });
    editorStateCache.set(cacheKey, state);
  }

  const view = new EditorView({ state, parent });
  const rafId = requestAnimationFrame(() => {
    emitPreviewEvent({
      stage: "settled",
      path: cacheKey,
      viewType: "markdown",
      variant: "compact",
      cached,
    });
  });
  return () => {
    cancelAnimationFrame(rafId);
    view.destroy();
  };
}
