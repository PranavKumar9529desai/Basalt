import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { composerSessionField } from "../composer/session";
import { renderModeFacet } from "../preview/render-mode";
import { compositionField } from "../preview/composition";
import { insertRegionBlocked } from "./engine";

class InsertPlaceholderWidget extends WidgetType {
  eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-insert-placeholder";
    span.setAttribute("aria-hidden", "true");
    span.textContent = "Press / to insert blocks";
    return span;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

const widget = new InsertPlaceholderWidget();
const decoration = Decoration.widget({ widget, side: 1 });

class PlaceholderPlugin {
  decorations: DecorationSet = Decoration.none;
  constructor(private readonly view: EditorView) {
    this.rebuild();
  }
  update(update: ViewUpdate): void {
    if (
      update.docChanged ||
      update.selectionSet ||
      update.focusChanged ||
      update.viewportChanged
    ) {
      this.rebuild();
    }
  }
  private rebuild(): void {
    const { state } = this.view;
    const none = Decoration.none;
    this.decorations = none;
    if (!this.view.hasFocus) return;
    if (state.facet(renderModeFacet) !== "live") return;
    if (state.field(compositionField, false)) return;
    if (state.selection.ranges.length !== 1 || !state.selection.main.empty) return;
    if (state.field(composerSessionField, false)?.session) return;
    const line = state.doc.lineAt(state.selection.main.head);
    if (line.text.length !== 0) return;
    if (insertRegionBlocked(state, line.from)) return;
    this.decorations = Decoration.set([decoration.range(line.from)]);
  }
}

/** "Press / to insert blocks" on the focused empty body line (live only). */
export const insertPlaceholderExtension = [
  ViewPlugin.fromClass(PlaceholderPlugin, {
    decorations: (plugin) => plugin.decorations,
  }),
  EditorView.baseTheme({
    ".cm-insert-placeholder": {
      color: "var(--sat-editor-placeholder)",
      fontSize: "var(--sat-type-body)",
      letterSpacing: "var(--sat-type-body-tracking)",
      pointerEvents: "none",
      userSelect: "none",
    },
  }),
];
