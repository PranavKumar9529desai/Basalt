import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import { escapeHtml } from "./utils";
import { sanitizeHtml } from "../preview/html-sanitize";
import { renderModeFacet } from "../preview/render-mode";

/**
 * Plugin-contributed fenced-block widget (ADR-056 §5).
 *
 * A WASM plugin claims a free fence info token (e.g. ` ```x-name ````) via a
 * `block-widget` editor-extension spec. The widget matches plain `FencedCode`
 * nodes, reads the opening fence's info token, and only renders when the token
 * equals the plugin's tag — no grammar change, no typed node, works on open
 * editors via the plugin compartment. Rendering is host-owned: the plugin
 * supplies at most a sanitized HTML `template` (with a `{{body}}` placeholder)
 * and a scoping `className`; the block's raw body is returned text-escaped, so
 * note content can never inject markup. Malformed/missing payload or mismatched
 * tag falls through to the plain code block (ADR-056: fail harmlessly).
 *
 * The caret contract mirrors the HTML/mermaid widgets: in live mode the block
 * renders as a rich widget only when the caret is NOT inside it; editing the
 * block shows the raw fenced source directly.
 */

/** Declarative payload inside a `block-widget` extension spec. */
export interface PluginBlockWidgetConfig {
  /** Fence info token this widget claims (e.g. "x-name"). Required. */
  tag: string;
  /** Optional scoping class on the widget container. */
  className?: string;
  /** Optional sanitized HTML wrapper; `{{body}}` is replaced by the escaped body. */
  template?: string;
}

interface PluginBlockModel {
  html: string;
  tag: string;
  className: string;
  from: number;
  to: number;
  active: boolean;
}

class PluginBlockWidget extends WidgetType {
  constructor(private model: PluginBlockModel) {
    super();
  }

  eq(other: PluginBlockWidget): boolean {
    return (
      this.model.html === other.model.html &&
      this.model.className === other.model.className &&
      this.model.from === other.model.from &&
      this.model.to === other.model.to
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("div");
    container.className = `cm-plugin-block ${this.model.className}`.trim();
    // `model.html` is already DOMPurify-clean; insert as-is and never re-process
    // the innerHTML sink afterward.
    container.innerHTML = this.model.html;

    // Clicking a rendered block should let the user edit its source: place the
    // caret just inside the block, which flips `active` → raw source on the next
    // selection-driven rebuild.
    container.addEventListener("mousedown", (event) => {
      event.preventDefault();
      view.dispatch({
        selection: { anchor: Math.min(this.model.from + 1, this.model.to) },
        scrollIntoView: true,
      });
      view.focus();
    });

    return container;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** Cheap node gate: only plain fenced code can be claimed (tag check needs doc text). */
const matches = (node: SyntaxNodeRef): boolean =>
  node.type.name === "FencedCode";

const infoToken = (lineText: string): string => {
  const m = /^\s*(?:`{3,}|~{3,})\s*([^\s`~]+)/.exec(lineText);
  return m ? m[1].toLowerCase() : "";
};

const parse = (
  state: EditorState,
  node: SyntaxNodeRef,
  tag: string,
  config: PluginBlockWidgetConfig,
): PluginBlockModel | null => {
  const openLine = state.doc.lineAt(node.from);
  if (infoToken(openLine.text) !== tag) return null;

  const endLine = state.doc.lineAt(node.to);
  const bodyStart = openLine.to + 1;
  const bodyEnd = endLine.from;
  const body =
    bodyStart < bodyEnd ? state.doc.sliceString(bodyStart, bodyEnd) : "";
  if (!body.trim()) return null;
  const escapedBody = escapeHtml(body);
  const html = config.template
    ? sanitizeHtml(config.template.replace(/\{\{body\}\}/g, escapedBody))
    : `<pre class="cm-plugin-block-body">${escapedBody}</pre>`;

  const headLine = state.doc.lineAt(state.selection.main.head).number;
  const blockFromLine = state.doc.lineAt(node.from).number;
  const blockToLine = endLine.number;
  const active =
    state.facet(renderModeFacet) === "live" &&
    headLine >= blockFromLine &&
    headLine <= blockToLine;

  return {
    html,
    tag,
    className: config.className ?? "",
    from: node.from,
    to: endLine.to,
    active,
  };
};

const span = (model: PluginBlockModel): { from: number; to: number } | null =>
  model.active ? null : { from: model.from, to: model.to };

const render = (
  model: PluginBlockModel,
  _state: EditorState,
): PluginBlockWidget | null =>
  model.active ? null : new PluginBlockWidget(model);

/** Build a `BlockWidgetSpec` from a plugin's declarative `block-widget` payload. */
export function pluginBlockWidgetSpec(
  config: PluginBlockWidgetConfig,
): BlockWidgetSpec<PluginBlockModel> {
  const tag = config.tag.trim().toLowerCase();
  return {
    id: `plugin-block-${tag}`,
    theme: PLUGIN_BLOCK_THEME,
    matches,
    parse: (state, node) => parse(state, node, tag, config),
    render,
    span,
  };
}

/** Theme for plugin block widgets. */
export const PLUGIN_BLOCK_THEME = EditorView.baseTheme({
  ".cm-plugin-block": {
    border: "1px solid var(--sat-layout-divider, rgba(255,255,255,0.1))",
    borderRadius: "6px",
    padding: "0.75rem 1rem",
    margin: "0.5rem 0",
    background: "var(--sat-surface-2, rgba(255,255,255,0.03))",
    overflowX: "auto",
    boxSizing: "border-box",
    cursor: "text",
  },
  ".cm-plugin-block-body": {
    margin: 0,
    fontFamily: "var(--sat-editor-monospace, monospace)",
    whiteSpace: "pre-wrap",
  },
});
