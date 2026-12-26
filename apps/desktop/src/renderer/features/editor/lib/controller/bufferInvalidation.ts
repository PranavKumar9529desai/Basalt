import { EditorView } from "@codemirror/view";
import { invalidateBlockWidgetsForPaths } from "@workspace/editor";

interface BufferInvalidationSlot {
  paths: Set<string>;
  framePending: boolean;
}
const BUFFER_INVALIDATION = Symbol("basalt.editorBufferInvalidation");

function invalidationState(view: EditorView): BufferInvalidationSlot {
  const slot = view as unknown as Record<
    symbol,
    BufferInvalidationSlot | undefined
  >;
  return (slot[BUFFER_INVALIDATION] ??= {
    paths: new Set<string>(),
    framePending: false,
  });
}

/**
 * Run `callback` on the next frame, with a timer fallback: an occluded or
 * minimized window stops delivering animation frames, and the pull still has
 * to happen.
 */
function scheduleFrame(callback: () => void): void {
  let settled = false;
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (settled) return;
    settled = true;
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timer !== undefined) clearTimeout(timer);
    callback();
  };
  if (typeof requestAnimationFrame === "function") {
    frame = requestAnimationFrame(run);
  }
  timer = setTimeout(run, 16);
}

/**
 * Coalesce one path-only buffer invalidation per frame for `view` and refresh
 * only the embeds displaying a changed path. No text crosses this seam:
 * widgets pull the canonical buffer through `getLatestDocText` when the
 * existing block-widget invalidation re-runs their request.
 */
export function scheduleBufferInvalidation(
  view: EditorView | null,
  path: string,
): void {
  if (!view) return;
  const state = invalidationState(view);
  state.paths.add(path);
  if (state.framePending) return;
  state.framePending = true;
  scheduleFrame(() => {
    state.framePending = false;
    const pending = state.paths;
    state.paths = new Set<string>();
    if (pending.size === 0) return;
    flushBufferInvalidations(view, pending);
  });
}

function flushBufferInvalidations(
  view: EditorView,
  paths: Set<string>,
): void {
  // The leaf may have unmounted while the frame was pending.
  if (!view.dom.isConnected) return;
  const owners = new Map<EditorView, Set<string>>();
  for (const root of view.contentDOM.querySelectorAll<HTMLElement>(
    ".cm-note-embed[data-note-embed-target]",
  )) {
    const target = root.dataset.noteEmbedTarget;
    if (!target || !paths.has(target)) continue;
    // The nearest `.cm-editor` owns this embed: a nested embed lives in its
    // own nested EditorView, which is refreshed instead of the outer one.
    const editor = root.closest(".cm-editor");
    if (!(editor instanceof HTMLElement)) continue;
    const owner = EditorView.findFromDOM(editor);
    if (!owner) continue;
    let changed = owners.get(owner);
    if (!changed) owners.set(owner, (changed = new Set()));
    changed.add(target);
  }
  // Path-only: the kernel refreshes the widgets displaying these paths, not
  // every embed/query mounted in the owning view.
  for (const [owner, changed] of owners) {
    invalidateBlockWidgetsForPaths(owner, changed);
  }
}
