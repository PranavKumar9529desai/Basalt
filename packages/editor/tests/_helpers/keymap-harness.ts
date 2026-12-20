/**
 * Shared CM6 keymap test harness — build a full-stack EditorView and dispatch
 * synthetic key events against it. Used by the input keymap suites so the
 * Range shim, editor factory, and event helper stay in one place.
 */
import { EditorSelection, type SelectionRange } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";
import type { EditorConfig } from "../../src/types";
import { setPreviewFocus } from "../../src/preview/live-preview";
import { forceCompleteParse } from "./force-complete-parse";
import {
  DEFAULT_EDITOR_SETTINGS,
  type EditorSettings,
} from "../../src/editor-settings";
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

let activeView: EditorView | null = null;

export function buildKeymapEditor(
  doc: string,
  selection?: EditorSelection | { anchor: number; head?: number } | number,
  settings?: Partial<EditorSettings>,
  overrides?: Partial<
    Pick<EditorConfig, "onFetchLinks" | "onFetchNoteOutline">
  >,
) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);

  const groups = createEditorExtensionGroups({
    settings: {
      ...DEFAULT_EDITOR_SETTINGS,
      showFloatingToolbar: true,
      ...settings,
    },
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    ...overrides,
  });

  let editorSelection: EditorSelection | SelectionRange;
  if (typeof selection === "number") {
    editorSelection = EditorSelection.cursor(selection);
  } else if (selection instanceof EditorSelection) {
    // Full EditorSelection instance
    editorSelection = selection;
  } else if (selection && typeof selection === "object") {
    // Plain { anchor, head? } object
    editorSelection = EditorSelection.single(
      selection.anchor,
      selection.head ?? selection.anchor,
    );
  } else {
    editorSelection = EditorSelection.cursor(0);
  }

  const view = new EditorView({
    doc,
    parent,
    selection: editorSelection,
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
  // Keymap suites assert rendered preview DOM as well as selections; a
  // partial tree from state init would leave those decorations stale.
  forceCompleteParse(view);

  activeView = view;
  return { view, parent, groups };
}

/**
 * Mark the surface focused for the live-preview field. A jsdom view never gets
 * a DOM focus event, and CM dispatches its focus effect from a timer; this is
 * the same effect `EditorView.focusChangeEffect` would send, so caret-reveal
 * tests stay deterministic.
 */
export function focusPreview(view: EditorView): void {
  view.dispatch({ effects: setPreviewFocus.of(true) });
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
