/**
 * Shared CM6 keymap test harness — build a full-stack EditorView and dispatch
 * synthetic key events against it. Used by the input keymap suites so the
 * Range shim, editor factory, and event helper stay in one place.
 */
import type { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

let activeView: EditorView | null = null;

export function buildKeymapEditor(
  doc: string,
  selection?: EditorSelection | number,
) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);

  const groups = createEditorExtensionGroups({
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
  });

  const view = new EditorView({
    doc,
    parent,
    selection:
      typeof selection === "number"
        ? { anchor: selection }
        : (selection ?? { anchor: 0 }),
    extensions: [
      ...groups.base,
      ...groups.syntax,
      ...groups.input,
      ...groups.livePreview,
      ...groups.suggestions,
      ...groups.links,
      ...groups.blockWidgets,
    ],
  });

  activeView = view;
  return { view, parent, groups };
}

export function dispatchKeyEvent(
  view: EditorView,
  key: string,
  mods?: { ctrl?: boolean; shift?: boolean; alt?: boolean },
): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: mods?.ctrl ?? false,
    shiftKey: mods?.shift ?? false,
    altKey: mods?.alt ?? false,
    bubbles: true,
    cancelable: true,
  });
  view.contentDOM.dispatchEvent(event);
  return event.defaultPrevented;
}

export function destroyKeymapEditor(): void {
  if (activeView) {
    activeView.destroy();
    activeView = null;
  }
  document.body.innerHTML = "";
}
