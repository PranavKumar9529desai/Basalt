import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  readingExtensions,
  type LinkTargetKind,
} from "@workspace/editor";
import { emitPreviewEvent } from "@workspace/ui/components/preview";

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

const COLD_MOUNT_FRAME_BUDGET_MS = 8;

export interface MarkdownThumbnailRuntime {
  /** Mount now when the frame budget allows, otherwise queue for the next frame. */
  runOrQueue(task: () => void): () => void;
  /** Record mount work already spent in the current frame. */
  noteWork(durationMs: number): void;
  /** Track cleanup so runtime disposal tears down every live thumbnail. */
  track(cleanup: () => void): () => void;
  dispose(): void;
}

/**
 * View-owned scheduler and lifecycle owner for markdown thumbnails. Never
 * module-global: one runtime per mounted Folder View bounds cold CodeMirror
 * mounts per frame and tears down every EditorView when the view unmounts.
 */
export function createMarkdownThumbnailRuntime(): MarkdownThumbnailRuntime {
  interface PendingMount {
    readonly run: () => void;
    cancelled: boolean;
  }
  const pending: PendingMount[] = [];
  const cleanups = new Set<() => void>();
  let frameRafId: number | null = null;
  let resetRafId: number | null = null;
  let usedMs = 0;
  let resetScheduled = false;
  let disposed = false;

  const cancelRaf = (id: number | null) => {
    if (id !== null) cancelAnimationFrame(id);
  };

  const resetFrameBudgetLater = () => {
    if (resetScheduled || disposed) return;
    resetScheduled = true;
    resetRafId = requestAnimationFrame(() => {
      resetRafId = null;
      usedMs = 0;
      resetScheduled = false;
    });
  };

  const flushColdMounts = () => {
    frameRafId = null;
    if (disposed) return;
    const frameStart = performance.now();
    while (pending.length > 0) {
      const entry = pending.shift()!;
      if (!entry.cancelled) entry.run();
      if (performance.now() - frameStart >= COLD_MOUNT_FRAME_BUDGET_MS) {
        break;
      }
    }
    if (pending.length > 0 && !disposed) {
      frameRafId = requestAnimationFrame(flushColdMounts);
    }
  };

  return {
    runOrQueue(task) {
      if (disposed) return () => {};
      resetFrameBudgetLater();
      if (usedMs < COLD_MOUNT_FRAME_BUDGET_MS) {
        task();
        return () => {};
      }
      const entry: PendingMount = { run: task, cancelled: false };
      pending.push(entry);
      if (frameRafId === null) {
        frameRafId = requestAnimationFrame(flushColdMounts);
      }
      return () => {
        entry.cancelled = true;
        const idx = pending.indexOf(entry);
        if (idx !== -1) pending.splice(idx, 1);
      };
    },
    noteWork(durationMs) {
      if (disposed) return;
      usedMs += durationMs;
      resetFrameBudgetLater();
    },
    track(cleanup) {
      if (disposed) {
        cleanup();
        return () => {};
      }
      cleanups.add(cleanup);
      return () => {
        cleanups.delete(cleanup);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of pending) entry.cancelled = true;
      pending.length = 0;
      cancelRaf(frameRafId);
      cancelRaf(resetRafId);
      frameRafId = null;
      resetRafId = null;
      for (const cleanup of Array.from(cleanups)) {
        cleanups.delete(cleanup);
        cleanup();
      }
    },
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
  runtime?: MarkdownThumbnailRuntime,
): () => void {
  const owner = runtime ?? createMarkdownThumbnailRuntime();
  const ownsRuntime = runtime === undefined;
  let view: EditorView | null = null;
  let settledRafId: number | null = null;
  let cancelQueued: (() => void) | null = null;
  let destroyed = false;

  let untrack = (): void => {};
  const destroyView = () => {
    if (destroyed) return;
    destroyed = true;
    cancelQueued?.();
    cancelQueued = null;
    if (settledRafId !== null) {
      cancelAnimationFrame(settledRafId);
      settledRafId = null;
    }
    view?.destroy();
    view = null;
    untrack();
    if (ownsRuntime) owner.dispose();
  };
  untrack = owner.track(destroyView);

  const mountCold = () => {
    if (destroyed) return;
    const t0 = performance.now();
    const state = EditorState.create({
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
    view = new EditorView({ state, parent });
    owner.noteWork(performance.now() - t0);
    settledRafId = requestAnimationFrame(() => {
      settledRafId = null;
      if (destroyed) return;
      emitPreviewEvent({
        stage: "settled",
        path: cacheKey,
        viewType: "markdown",
        variant: "compact",
        cached: false,
      });
    });
  };
  cancelQueued = owner.runOrQueue(mountCold);

  return destroyView;
}
