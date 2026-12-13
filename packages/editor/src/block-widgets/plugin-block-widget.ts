import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { escapeHtml } from "../lib/escape";
import { sanitizeHtml } from "../preview/html-sanitize";

/**
 * Rendering half of a plugin block language (ADR-049 §5).
 *
 * `registerBlockLanguage` owns the fence tags and the typed node the single
 * grammar emits; this module only builds the widget that claims that typed
 * node. No fence tag is compared here — claim arbitration is a descriptor
 * fact, so a plugin cannot render a fence its language never claimed.
 *
 * Rendering is host-owned: the plugin supplies at most a sanitized HTML
 * `template` (with a `{{body}}` placeholder) and a scoping `className`; the
 * block's raw body is text-escaped, so note content can never inject markup.
 * The caret contract is the kernel default: in live mode the block renders as
 * a rich widget only while the caret is outside it.
 */

export interface PluginWidgetContent {
  /** Stable id of the owning block language. */
  readonly id: string;
  /** Typed node the registered block language makes the parser emit. */
  readonly nodeName: string;
  /** Optional scoping class on the widget container. */
  readonly className?: string;
  /** Optional sanitized HTML wrapper; `{{body}}` is replaced by the escaped body. */
  readonly template?: string;
}

/** Canonical fence-tag form: trimmed and lower-cased. */
export function normalizeBlockTag(tag: string): string {
  return tag.trim().toLowerCase();
}

/** The single warn-and-drop path every rejection goes through. */
export function rejectPluginExtension(kind: string, reason: string): null {
  console.warn(`[plugin-runtime] Rejected ${kind} spec: ${reason}`);
  return null;
}

/** Build the widget spec for a registered plugin block language. */
export function createPluginWidgetSpec(
  content: PluginWidgetContent,
): BlockWidgetSpec {
  const { id, nodeName, className, template } = content;
  return {
    id: `plugin-block-${id}`,
    theme: PLUGIN_BLOCK_THEME,
    claim: (probe) => probe.node === nodeName && probe.bodyLength > 0,
    span: (source) => ({ from: source.from, to: source.to }),
    height: () => 120,
    // The editor owns the caret: a click on the rendered block reveals the raw
    // source through `ui.reveal()`, and typing must reach the document.
    events: "editor",
    mount: (source, ui) => {
      // Content root inside the kernel frame: the transparent outer rhythm
      // is padding on this root, outside the painted box (README "Block
      // widget geometry").
      const root = document.createElement("div");
      root.className = "cm-plugin-block-root";

      const container = document.createElement("div");
      container.className = `cm-plugin-block ${className ?? ""}`.trim();

      // ADR-012 §5: sanitization happens at DOM creation, never in the build —
      // an off-screen window must not pay DOMPurify for every plugin fence.
      const escapedBody = escapeHtml(source.body);
      const html = template
        ? sanitizeHtml(template.replace(/\{\{body\}\}/g, escapedBody))
        : `<pre class="cm-plugin-block-body">${escapedBody}</pre>`;
      // DOMPurify-clean; insert as-is and never re-process the sink afterward.
      container.innerHTML = html;

      // Clicking a rendered block — including the root's rhythm padding —
      // should let the user edit its source.
      root.addEventListener("mousedown", (event) => {
        event.preventDefault();
        ui.reveal();
      });

      root.appendChild(container);
      return { el: root };
    },
  };
}

/** Theme for plugin block widgets. */
const PLUGIN_BLOCK_THEME = EditorView.baseTheme({
  // Outer rhythm padding on the content root, outside the painted box; the
  // kernel frame contains it in the measured height.
  ".cm-plugin-block-root": {
    padding: "0.5rem 0",
  },
  // Padding does not collapse between stacked widgets, so the follow-on widget
  // drops its top padding to keep one 0.5rem gap. Frames are the siblings here.
  ".cm-block-frame:has(> .cm-plugin-block-root) + .cm-block-frame > .cm-plugin-block-root":
    {
      paddingTop: "0",
    },
  ".cm-plugin-block": {
    border: "1px solid var(--sat-layout-divider, rgba(255,255,255,0.1))",
    borderRadius: "6px",
    padding: "0.75rem 1rem",
    margin: "0",
    background: "var(--sat-surface-2, rgba(255,255,255,0.03))",
    overflowX: "auto",
    boxSizing: "border-box",
    cursor: "text",
  },
  ".cm-plugin-block-body": {
    margin: 0,
    fontFamily: "var(--sat-font-mono, monospace)",
    whiteSpace: "pre-wrap",
  },
});
