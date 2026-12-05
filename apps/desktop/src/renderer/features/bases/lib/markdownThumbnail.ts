import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions, type LinkTargetKind } from "@workspace/editor";
import { PreviewLruCache } from "@workspace/views";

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
    maxWidth: "none",
    marginInline: "0",
  },
  ".cm-line": {
    lineHeight: "var(--sat-editor-line-height, 1.55)",
    maxWidth: "none",
  },
  ".cm-content .cm-embed-media": {
    display: "flex",
    width: "fit-content",
    maxWidth: "100%",
    marginLeft: "auto",
    marginRight: "auto",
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
  return () => {
    view.destroy();
  };
}
