/**
 * The selected embed's visual state: a ring on the widget root and no caret in
 * the editor. Split from the keyboard layer so the styling can be read (and
 * the key handlers tested) without the theme, and vice versa.
 *
 * The per-widget class is painted by the widget itself (`eq` + `updateDOM`, so
 * a selection change never rebuilds an `<img>`); this plugin only owns the
 * editor-root class that suppresses the caret.
 */
import { EditorView, ViewPlugin } from "@codemirror/view";
import {
  EMBED_SELECTED_CLASS,
  EMBED_SELECTED_EDITOR_CLASS,
} from "./embed-contract";
import { selectedEmbed } from "./embed-lookup";

export const EMBED_SELECTION_THEME = EditorView.baseTheme({
  [`.${EMBED_SELECTED_CLASS}`]: {
    outline: "2px solid var(--sat-accent-primary)",
    outlineOffset: "2px",
  },
  [`.${EMBED_SELECTED_EDITOR_CLASS} .cm-cursorLayer`]: {
    display: "none",
  },
  [`.${EMBED_SELECTED_EDITOR_CLASS} .cm-content`]: {
    caretColor: "transparent",
  },
});

class EmbedSelectionHighlight {
  private on = false;

  constructor(private readonly view: EditorView) {
    this.sync();
  }

  update(): void {
    this.sync();
  }

  destroy(): void {
    this.view.dom.classList.remove(EMBED_SELECTED_EDITOR_CLASS);
  }

  private sync(): void {
    const on = !!selectedEmbed(this.view.state);
    if (on === this.on) return;
    this.on = on;
    this.view.dom.classList.toggle(EMBED_SELECTED_EDITOR_CLASS, on);
  }
}

export const embedSelectionHighlight = ViewPlugin.fromClass(
  EmbedSelectionHighlight,
);
