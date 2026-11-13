import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { sanitizeHtml } from "../preview/html-sanitize";
import { HTML_TYPOGRAPHY_CSS } from "../preview/html-typography";

let typographyInjected = false;
// The shared .sat-html + .cm-content typography stylesheet covers both block
// widgets (.sat-html) and inline HTML elements rendered by the browser
// (.cm-content). Injected once at editor creation; idempotent.
export function ensureTypographyStyle(): void {
  if (typographyInjected || typeof document === "undefined") return;
  typographyInjected = true;
  if (document.querySelector("[data-sat-html-typography]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-sat-html-typography", "");
  style.textContent = HTML_TYPOGRAPHY_CSS;
  document.head.appendChild(style);
}

// A raw HTMLBlock renders as sanitized rich HTML while the caret is off the
// block; the kernel's caret reveal emits no replacement when the caret is
// inside the span, so the raw source stays editable/navigable. Sanitization
// runs in `mount` — CM calls it only for widgets that actually enter the DOM,
// so an off-screen window never pays a DOMPurify pass (ADR-085 §5).
export const htmlBlockSpec: BlockWidgetSpec = {
  id: "html-block",
  claim: (probe) => probe.node === "HTMLBlock",
  span: (source) => ({ from: source.from, to: source.to }),
  height: () => -1,
  events: "editor",
  mount: (source, ui) => {
    ensureTypographyStyle();
    const container = document.createElement("div");
    container.className = "cm-live-html-block sat-html";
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
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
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
