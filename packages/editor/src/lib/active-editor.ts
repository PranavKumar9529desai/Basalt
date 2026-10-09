/**
 * Locate the active markdown EditorView from the DOM — the cross-feature
 * seam for "insert text at the caret" (templates, tasks, DnD). Uses CM6's
 * own DOM registry so any feature can dispatch into the editor without
 * importing app code (ADR-011 shell/feature decoupling).
 */
import { EditorView } from "@codemirror/view";

/**
 * Active markdown editor: the focused editor if any, else the first visible
 * one. Same DOM-level access pattern as the templates feature — keeps
 * callers self-contained (no cross-feature imports).
 */
export function findActiveMarkdownEditor(): EditorView | null {
  const focused = EditorView.findFromDOM(document.activeElement as HTMLElement);
  if (focused) return focused;
  const els = document.querySelectorAll<HTMLElement>(".cm-editor");
  for (const el of els) {
    const view = EditorView.findFromDOM(el);
    if (view) return view;
  }
  return null;
}
/**
 * Derive a note's title from its first H1 heading, matching the inline-title
 * model. Returns "Untitled" when the editor has no heading.
 */
export function activeNoteTitle(view: EditorView | null): string {
  if (!view || view.state.doc.lines === 0) return "Untitled";
  const firstLine = view.state.doc.line(1).text;
  const heading = firstLine.match(/^#\s+(.+)/);
  return heading?.[1] ?? "Untitled";
}
