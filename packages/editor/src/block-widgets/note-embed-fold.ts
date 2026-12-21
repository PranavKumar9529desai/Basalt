/**
 * Whole-embed fold state for note embeds.
 *
 * Fold state is *view* state, as for callouts: the note keeps its bytes and a
 * reopened editor starts expanded. One entry per embed, keyed by the wikilink
 * node start (the same position both the at-rest widget and its beside-source
 * copy report), mapped through document changes so an edit above the embed
 * keeps its fold.
 *
 * The widget reads the state through the DOM sync below rather than through
 * `BlockUi`: a fold is applied to every mounted copy of one embed, and the
 * copies are plain widget DOM, not editor state consumers.
 */
import type { Extension } from "@codemirror/state";
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

export interface NoteEmbedFold {
  /** Wikilink node start of the embed. */
  pos: number;
  collapsed: boolean;
}

export const setNoteEmbedFold = StateEffect.define<NoteEmbedFold>();

export const noteEmbedFoldField = StateField.define<readonly NoteEmbedFold[]>({
  create: () => [],
  update(folds, tr) {
    let next = folds;
    if (tr.docChanged) {
      next = folds
        .map((fold) => ({
          pos: tr.changes.mapPos(fold.pos, 1),
          collapsed: fold.collapsed,
        }))
        .filter((fold) => fold.pos <= tr.state.doc.length);
    }
    for (const effect of tr.effects) {
      if (!effect.is(setNoteEmbedFold)) continue;
      next = next.filter((fold) => fold.pos !== effect.value.pos);
      next = [...next, effect.value];
    }
    return next;
  },
});

/** The user's fold choice for the embed starting at `pos`, or null. */
export function noteEmbedFoldOverride(
  folds: readonly NoteEmbedFold[],
  pos: number,
): boolean | null {
  for (const fold of folds) if (fold.pos === pos) return fold.collapsed;
  return null;
}

const COLLAPSED_CLASS = "is-collapsed";

/** Apply one fold choice to a mounted embed root (chrome + compact card). */
export function applyNoteEmbedFold(root: HTMLElement, collapsed: boolean): void {
  root.classList.toggle(COLLAPSED_CLASS, collapsed);
  const button = root.querySelector<HTMLElement>(".cm-note-embed-fold");
  if (!button) return;
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute("aria-label", collapsed ? "Expand embed" : "Collapse embed");
}

/**
 * Reapply the session fold entry to one mounted root. The root finds its own
 * owner editor, so a repaint driven by async data (which is not a view update)
 * cannot leave a fresh copy on the default expanded state.
 */
export function syncNoteEmbedRoot(root: HTMLElement): void {
  const editor = root.closest(".cm-editor");
  if (!(editor instanceof HTMLElement)) return;
  const view = EditorView.findFromDOM(editor);
  if (!view) return;
  const folds = view.state.field(noteEmbedFoldField, false) ?? [];
  const pos = Number(root.dataset.noteEmbedFrom);
  applyNoteEmbedFold(
    root,
    Number.isFinite(pos) && noteEmbedFoldOverride(folds, pos) === true,
  );
}

function syncRoots(view: EditorView): void {
  const roots = view.contentDOM.querySelectorAll<HTMLElement>(".cm-note-embed");
  if (roots.length === 0) return;
  for (const root of roots) {
    // Nested reading surfaces are their own EditorView with their own fold
    // state; this view only owns the roots directly inside it.
    if (root.closest(".cm-editor") !== view.dom) continue;
    syncNoteEmbedRoot(root);
  }
}

/**
 * Widgets mount after view plugins update, so the DOM sync is deferred to a
 * microtask: by then the new beside-source copy exists and reads the same
 * entry as the copy it replaces.
 */
class NoteEmbedFoldSync {
  private scheduled = false;

  constructor(private readonly view: EditorView) {
    this.schedule();
  }

  update(update: ViewUpdate): void {
    const before = update.startState.field(noteEmbedFoldField, false) ?? [];
    const after = update.state.field(noteEmbedFoldField, false) ?? [];
    // With no entries every root is on its default expanded chrome; only a
    // live fold makes the DOM worth reconciling.
    if (before.length === 0 && after.length === 0) return;
    if (
      update.docChanged ||
      update.viewportChanged ||
      // Moving the caret swaps the at-rest copy for its beside-source copy
      // (and back); the fresh root inherits the one shared choice.
      update.selectionSet ||
      before !== after
    ) {
      this.schedule();
    }
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      syncRoots(this.view);
    });
  }
}

const noteEmbedFoldSync = ViewPlugin.fromClass(NoteEmbedFoldSync);

/** Fold field + DOM sync, bundled into the widget family's theme extension. */
export const noteEmbedFoldExtension: Extension = [
  noteEmbedFoldField,
  noteEmbedFoldSync,
];
