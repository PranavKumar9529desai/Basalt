/**
 * Obsidian-style two-step Select All in Live Preview.
 *
 * The Properties panel is a block widget whose source stays hidden: a caret
 * inside the YAML is invisible and typing there corrupts the block. Select All
 * therefore stops at the note body first, and only a second Mod-a takes the
 * whole file (ADR-0142's overlay then lights the Properties block as a widget).
 *
 * `bodyStart` is the canonical body boundary (frontmatter scanner + blank-line
 * skip); this module leaves frontmatter parsing to it. Without frontmatter, an
 * empty body, or in `source` mode the handler declines, so CodeMirror's own
 * `selectAll` selects `[0, doc.length]` in one step.
 */
import { EditorSelection } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import { bodyStart } from "../frontmatter/body-start";
import { renderModeFacet } from "../preview/render-mode";

/** Mod-a: the body on the first press, the whole file on the second. */
export function selectAllBodyFirst(view: EditorView): boolean {
  const state = view.state;
  if (state.facet(renderModeFacet) !== "live") return false;
  const bodyFrom = bodyStart(state.doc);
  if (bodyFrom === 0 || bodyFrom >= state.doc.length) return false;

  const selection = state.selection;
  const bodySelected =
    selection.ranges.length === 1 &&
    selection.main.from === bodyFrom &&
    selection.main.to === state.doc.length;
  view.dispatch({
    selection: bodySelected
      ? EditorSelection.single(0, state.doc.length)
      : EditorSelection.single(bodyFrom, state.doc.length),
    userEvent: "select",
  });
  return true;
}

/** Highest precedence in the edit-mode `input` group: runs ahead of
 *  `defaultKeymap`'s `selectAll`. */
export const selectAllKeymap: KeyBinding[] = [
  { key: "Mod-a", run: selectAllBodyFirst },
];
