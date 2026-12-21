import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  readingExtensions,
  type LinkTargetKind,
} from "@workspace/editor";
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
  /** Note this thumbnail renders: scopes relative links, embeds and media. */
  sourcePath?: string;
  resolveAsset?: (target: string, sourcePath?: string) => string | null;
  getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  resolveLinkTargetKind?: (
    target: string,
    sourcePath?: string,
  ) => LinkTargetKind;
  findLinkTarget?: (
    target: string,
    sourcePath?: string,
  ) => { path: string; type?: "note" | "folder" } | undefined;
  readNoteText?: (path: string) => Promise<string | null>;
  isMermaidTrusted?: () => boolean;
  trustMermaidVault?: () => void;
}

export function clearMarkdownThumbnailStateCache(): void {
  editorStateCache.clear();
}

registerPreviewCacheReset(clearMarkdownThumbnailStateCache);

export function invalidateMarkdownThumbnailStatePath(path: string): void {
  editorStateCache.invalidatePath(path);
}

const COLD_MOUNT_FRAME_BUDGET_MS = 8;
const pendingColdMounts: Array<() => void> = [];
let coldMountRafId: number | null = null;
let currentFrameUsedMs = 0;
let currentFrameResetScheduled = false;

function resetFrameBudgetLater(): void {
  if (currentFrameResetScheduled) return;
  currentFrameResetScheduled = true;
  requestAnimationFrame(() => {
    currentFrameUsedMs = 0;
    currentFrameResetScheduled = false;
  });
}

function flushColdMounts(): void {
  coldMountRafId = null;
  const frameStart = performance.now();
  while (pendingColdMounts.length > 0) {
    const task = pendingColdMounts.shift();
    task?.();
    if (performance.now() - frameStart >= COLD_MOUNT_FRAME_BUDGET_MS) {
      break;
    }
  }
  if (pendingColdMounts.length > 0) {
    coldMountRafId = requestAnimationFrame(flushColdMounts);
  }
}

function enqueueColdMount(task: () => void): () => void {
  let cancelled = false;
  const wrapped = () => {
    if (!cancelled) task();
  };
  pendingColdMounts.push(wrapped);
  if (coldMountRafId === null) {
    coldMountRafId = requestAnimationFrame(flushColdMounts);
  }
  return () => {
    cancelled = true;
    const idx = pendingColdMounts.indexOf(wrapped);
    if (idx !== -1) pendingColdMounts.splice(idx, 1);
  };
}

/**
 * Mount a non-interactive read-only CodeMirror thumbnail using `readingExtensions`
 * with `thumbnail: true` (heavy async blocks stubbed, no background IPC).
 */
export function mountMarkdownThumbnail(
  parent: HTMLElement,
  {
    doc,
    cacheKey,
    sourcePath,
    resolveAsset,
    getDrawingSvg,
    resolveLinkTargetKind,
    findLinkTarget,
    readNoteText,
    isMermaidTrusted,
    trustMermaidVault,
  }: MountMarkdownThumbnailOptions,
): () => void {
  const cachedState = editorStateCache.get(cacheKey);
  if (cachedState) {
    const view = new EditorView({ state: cachedState, parent });
    const rafId = requestAnimationFrame(() => {
      emitPreviewEvent({
        stage: "settled",
        path: cacheKey,
        viewType: "markdown",
        variant: "compact",
        cached: true,
      });
    });
    return () => {
      cancelAnimationFrame(rafId);
      view.destroy();
    };
  }

  let view: EditorView | null = null;
  let settledRafId: number | null = null;
  let cancelQueued: (() => void) | null = null;

  const mountCold = () => {
    const t0 = performance.now();
    let state = editorStateCache.get(cacheKey);
    const cached = Boolean(state);
    if (!state) {
      state = EditorState.create({
        doc,
        extensions: [
          ...readingExtensions({
            thumbnail: true,
            sourcePath: sourcePath ? () => sourcePath : undefined,
            resolveAsset,
            getDrawingSvg,
            resolveLinkTargetKind,
            findLinkTarget,
            readNoteText,
            isMermaidTrusted,
            trustMermaidVault,
          }),
          THUMBNAIL_EDITOR_THEME,
        ],
      });
      editorStateCache.set(cacheKey, state);
    }
    view = new EditorView({ state, parent });
    currentFrameUsedMs += performance.now() - t0;
    settledRafId = requestAnimationFrame(() => {
      emitPreviewEvent({
        stage: "settled",
        path: cacheKey,
        viewType: "markdown",
        variant: "compact",
        cached,
      });
    });
  };

  resetFrameBudgetLater();
  if (currentFrameUsedMs < COLD_MOUNT_FRAME_BUDGET_MS) {
    mountCold();
  } else {
    cancelQueued = enqueueColdMount(mountCold);
  }

  return () => {
    cancelQueued?.();
    if (settledRafId !== null) cancelAnimationFrame(settledRafId);
    view?.destroy();
  };
}
