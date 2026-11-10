//! Framework-free DOM predicates. Two features (graph, canvas) both need to
//! know whether a keyboard event belongs to a text field, so the rule lives
//! here instead of twice in feature code.

/**
 * True when the event target is a place where typing means text — an input,
 * a textarea, a contenteditable (including CodeMirror's editor), so a global
 * shortcut must not act on it.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable ||
    !!target.closest("[contenteditable]") ||
    !!target.closest(".cm-editor")
  );
}
