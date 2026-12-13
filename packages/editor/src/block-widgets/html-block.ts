import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { sanitizeHtml } from "../preview/html-sanitize";

// A raw HTMLBlock renders as sanitized rich HTML while the caret is off the
// block; the kernel's caret reveal emits no replacement when the caret is
// inside the span, so the raw source stays editable/navigable. Sanitization
// runs in `mount` — CM calls it only for widgets that actually enter the DOM,
// so an off-screen window never pays a DOMPurify pass (ADR-012 §5).
export const htmlBlockSpec: BlockWidgetSpec = {
  id: "html-block",
  claim: (probe) => probe.node === "HTMLBlock",
  span: (source) => ({ from: source.from, to: source.to }),
  height: () => 120,
  events: "editor",
  mount: (source, ui) => {
    const container = document.createElement("div");
    container.className = "cm-live-html-block sat-prose";
    // DOMPurify-clean output; insert as-is and never re-process the
    // innerHTML sink afterward.
    container.innerHTML = sanitizeHtml(source.content);

    // Clicking a rendered block should let the user edit its source: the
    // kernel places the caret just inside the block, which reveals raw source
    // on the next selection-driven rebuild.
    container.addEventListener("mousedown", (event) => {
      event.preventDefault();
      ui.reveal();
    });

    return { el: container };
  },
};

/** Theme for the rendered HTML block. */
export const HTML_BLOCK_THEME = EditorView.baseTheme({
  ".cm-live-html-block": {
    border: "1px solid var(--sat-layout-divider, rgba(255,255,255,0.1))",
    borderRadius: "6px",
    padding: "0.75rem 1rem",
    margin: "0",
    background: "var(--sat-surface-2, rgba(255,255,255,0.03))",
    overflowX: "auto",
    boxSizing: "border-box",
    cursor: "text",
  },
});
