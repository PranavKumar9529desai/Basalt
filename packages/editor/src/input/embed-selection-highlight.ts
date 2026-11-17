/**
 * The selected embed's visual state: a ring on the rendered embed and no caret
 * in the editor. Split from the keyboard layer so the styling can be read (and
 * the key handlers tested) without the theme, and vice versa.
 *
 * The per-widget class is painted here from the selection state, not from the
 * widget's identity: kernel widgets are reused across selection changes (the
 * whole point of their `eq`), so a selection dimension there would repaint
 * every block widget on every caret move.
 */
import { EditorView, ViewPlugin } from "@codemirror/view";
import {
  EMBED_SELECTED_CLASS,
  EMBED_SELECTED_EDITOR_CLASS,
} from "./embed-contract";
import { embedSelectionField } from "./embed-state";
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
  private selectedEl: HTMLElement | null = null;
  private observer?: MutationObserver;

  constructor(private readonly view: EditorView) {
    this.sync();
  }

  update(): void {
    this.sync();
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    this.view.dom.classList.remove(EMBED_SELECTED_EDITOR_CLASS);
    this.selectedEl?.classList.remove(EMBED_SELECTED_CLASS);
    this.selectedEl = null;
  }

  private sync(): void {
    const state = this.view.state;
    const selection = state.field(embedSelectionField, false);
    const on = !!selection && !!selectedEmbed(state);
    if (on !== this.on) {
      this.on = on;
      this.view.dom.classList.toggle(EMBED_SELECTED_EDITOR_CLASS, on);
    }
    // A source rewrite rebuilds the widget DOM after this plugin's update runs.
    // While an embed is selected, follow content mutations so the ring lands on
    // the new element instead of the one CM is about to replace.
    if (on && !this.observer && typeof MutationObserver !== "undefined") {
      this.observer = new MutationObserver(() => this.sync());
      this.observer.observe(this.view.contentDOM, {
        childList: true,
        subtree: true,
      });
    } else if (!on && this.observer) {
      this.observer.disconnect();
      this.observer = undefined;
    }

    let el: HTMLElement | null = null;
    if (selection) {
      const host = this.view.dom.querySelector<HTMLElement>(
        `[data-embed-from="${selection.from}"]`,
      );
      el = host?.querySelector<HTMLElement>(".cm-embed-media") ?? host;
    }
    if (el !== this.selectedEl) {
      this.selectedEl?.classList.remove(EMBED_SELECTED_CLASS);
      el?.classList.add(EMBED_SELECTED_CLASS);
      this.selectedEl = el;
    }
  }
}

export const embedSelectionHighlight = ViewPlugin.fromClass(
  EmbedSelectionHighlight,
);
