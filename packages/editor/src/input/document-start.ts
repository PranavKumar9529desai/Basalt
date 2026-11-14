import { EditorView, type KeyBinding } from "@codemirror/view";
import { bodyStart } from "../frontmatter/body-start";
import { renderModeFacet } from "../preview/render-mode";

/** Body start, or null when there is no hidden block (or source mode shows it). */
function bodyTarget(view: EditorView): number | null {
  if (view.state.facet(renderModeFacet) === "source") return null;
  const target = bodyStart(view.state.doc);
  return target === 0 ? null : target;
}

/** Ctrl/Cmd-Home: first content position, not the hidden frontmatter. */
export function moveToBodyStart(view: EditorView): boolean {
  const target = bodyTarget(view);
  if (target === null) return false;
  view.dispatch({
    selection: { anchor: target },
    effects: EditorView.scrollIntoView(target, { y: "start" }),
  });
  return true;
}

/** Shift variant: select from the caret to the body start. */
function selectToBodyStart(view: EditorView): boolean {
  const target = bodyTarget(view);
  if (target === null) return false;
  view.dispatch({
    selection: { anchor: view.state.selection.main.head, head: target },
    effects: EditorView.scrollIntoView(target, { y: "start" }),
  });
  return true;
}

export const documentStartKeymap: KeyBinding[] = [
  { key: "Mod-Home", run: moveToBodyStart, shift: selectToBodyStart },
  { mac: "Cmd-ArrowUp", run: moveToBodyStart, shift: selectToBodyStart },
];
