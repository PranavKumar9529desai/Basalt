/**
 * The rendered body of a note embed: one nested read-only EditorView that
 * mounts only while the embed is in the viewport, patches its document in
 * place when fresh text arrives, and keeps its scroll position across both.
 *
 * Mounting policy is the widget's, not the kernel's: `spec.mount` cannot defer
 * itself, so this module observes the embed root and creates the nested view
 * on the first intersection, keeping a height estimate until then. Reading,
 * document/export and print surfaces are not viewport-gated — their content
 * stays complete even off screen.
 */
import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import type { BlockHost } from "./contract";
import { createNoteEmbedSurface } from "./note-embed-surface";

export interface NoteEmbedContent {
  path: string;
  subpath: string;
  title: string;
  text: string;
}

export interface NoteEmbedBodyOptions {
  root: HTMLElement;
  host: () => BlockHost;
  /** Live editors mount the nested view only when visible. */
  viewportGated: boolean;
  bodyId: () => string;
  estimateHeight: number;
  measure: () => void;
  onDispose: (fn: () => void) => void;
  /** Recursive widget specs for the nested reading surface. */
  extraExtensions?: Extension[];
}

export interface NoteEmbedBody {
  render(content: NoteEmbedContent): void;
  clear(): void;
}

/**
 * Smallest replacement turning `before` into `after`. A whole-document replace
 * would map every fold and the selection to the document edge; a minimal change
 * keeps both where the user left them.
 */
export function minimalTextChange(
  before: string,
  after: string,
): { from: number; to: number; insert: string } {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before.charCodeAt(start) === after.charCodeAt(start)) {
    start += 1;
  }
  let end = 0;
  while (
    end < shortest - start &&
    before.charCodeAt(before.length - 1 - end) ===
      after.charCodeAt(after.length - 1 - end)
  ) {
    end += 1;
  }
  return {
    from: start,
    to: before.length - end,
    insert: after.slice(start, after.length - end),
  };
}

/**
 * Whether `el` intersects the window's viewport, or `null` when it has no
 * layout box yet (jsdom, a detached widget): callers treat unknown as "leave
 * the decision to IntersectionObserver".
 */
function viewportVisible(el: HTMLElement): boolean | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  const view = el.ownerDocument.defaultView;
  if (!view) return null;
  return (
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < view.innerHeight &&
    rect.left < view.innerWidth
  );
}

export function createNoteEmbedBody(options: NoteEmbedBodyOptions): NoteEmbedBody {
  const {
    root,
    host,
    viewportGated,
    bodyId,
    estimateHeight,
    measure,
    onDispose,
    extraExtensions = [],
  } = options;

  const placeholder = document.createElement("div");
  placeholder.className = "cm-note-embed-placeholder";
  placeholder.style.height = `${estimateHeight}px`;

  // jsdom and print pipelines have no IntersectionObserver: mount eagerly
  // rather than deferring content that may go unobserved.
  const gated =
    viewportGated && typeof IntersectionObserver !== "undefined";
  let visible = !gated;
  let observer: IntersectionObserver | null = null;
  let child: EditorView | null = null;
  let surfaceEl: HTMLElement | null = null;
  let pending: NoteEmbedContent | null = null;
  let renderedPath = "";
  let renderedText = "";
  let savedScroll = 0;

  root.dataset.noteEmbedViewport = visible ? "visible" : "deferred";

  const dropPlaceholder = (): void => placeholder.remove();
  const ensurePlaceholder = (): void => {
    if (!placeholder.isConnected) root.appendChild(placeholder);
  };

  const disposeChild = (rememberScroll: boolean): void => {
    if (!child) return;
    if (rememberScroll) savedScroll = child.scrollDOM.scrollTop;
    child.destroy();
    child = null;
    surfaceEl?.remove();
    surfaceEl = null;
    renderedPath = "";
    renderedText = "";
  };

  const updateChild = (content: NoteEmbedContent): void => {
    if (!child || content.text === renderedText) return;
    const scrollTop = child.scrollDOM.scrollTop;
    child.dispatch({ changes: minimalTextChange(renderedText, content.text) });
    child.scrollDOM.scrollTop = scrollTop;
    renderedText = content.text;
    measure();
  };

  const mountChild = (content: NoteEmbedContent): void => {
    pending = content;
    if (!visible) {
      ensurePlaceholder();
      return;
    }
    dropPlaceholder();
    if (child && renderedPath === content.path) {
      updateChild(content);
      return;
    }
    if (child) {
      disposeChild(false);
      savedScroll = 0;
    }
    const surface = document.createElement("div");
    surface.className = "cm-note-embed-body sat-prose";
    surface.id = bodyId();
    root.appendChild(surface);
    surfaceEl = surface;
    child = createNoteEmbedSurface(surface, {
      host: host(),
      path: content.path,
      text: content.text,
      extraExtensions,
    });
    renderedPath = content.path;
    renderedText = content.text;
    // Re-entering the viewport restores where the reader was, not the top.
    child.scrollDOM.scrollTop = savedScroll;
    measure();
  };

  const setVisible = (next: boolean): void => {
    if (next === visible) return;
    visible = next;
    root.dataset.noteEmbedViewport = next ? "visible" : "deferred";
    if (next) {
      dropPlaceholder();
      if (pending) mountChild(pending);
      measure();
      return;
    }
    // Leaving the viewport releases the nested view and its listeners; the
    // data stays pulled so re-entry does not read again.
    disposeChild(true);
    if (pending) ensurePlaceholder();
  };

  if (gated) {
    observer = new IntersectionObserver((observed) => {
      for (const entry of observed) {
        if (entry.target === root) setVisible(entry.isIntersecting);
      }
    });
    observer.observe(root);
    // IntersectionObserver delivers on a rendering frame, and an occluded
    // window stops rendering frames: a synchronously visible embed would sit
    // on its placeholder forever. One microtask re-checks real geometry.
    queueMicrotask(() => {
      if (!observer) return;
      if (viewportVisible(root) === true) setVisible(true);
    });
    onDispose(() => {
      observer?.disconnect();
      observer = null;
    });
  }

  onDispose(() => {
    disposeChild(false);
    pending = null;
    dropPlaceholder();
  });

  return {
    render: mountChild,
    clear(): void {
      pending = null;
      disposeChild(false);
      dropPlaceholder();
    },
  };
}
