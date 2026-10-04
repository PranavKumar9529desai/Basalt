/**
 * Live Preview — horizontal-rule replacement widget and its theme.
 */
import { EditorView, WidgetType } from "@codemirror/view";

export class HorizontalRuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("hr");
    hr.className = "cm-live-hr";
    return hr;
  }
  ignoreEvent() {
    return true;
  }
}

export const horizontalRuleWidget = new HorizontalRuleWidget();

export const HR_THEME = EditorView.baseTheme({
  ".cm-live-hr": {
    border: "none",
    borderTop: "2px solid var(--sat-editor-hr, #1f2937)",
    margin: "0.5rem 0",
    display: "block",
  },
});
