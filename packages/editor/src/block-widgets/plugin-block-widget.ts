import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { escapeHtml } from "../lib/escape";
import { sanitizeHtml } from "../preview/html-sanitize";
import { blockLanguageForTag } from "../syntax/block-language-data";

/**
 * Plugin-contributed fenced-block widget (ADR-049 §5).
 *
 * A WASM plugin claims a free fence info token (e.g. ` ```x-name ````) via a
 * `block-widget` editor-extension spec. The kernel routes plain `FencedCode`
 * nodes here only when the fence tag equals the plugin's tag — the comparison
 * lives in `claim`, using `BlockProbe.info`, so no document text is read during
 * arbitration. Rendering is host-owned: the plugin supplies at most a sanitized
 * HTML `template` (with a `{{body}}` placeholder) and a scoping `className`;
 * the block's raw body is text-escaped, so note content can never inject
 * markup. Malformed/missing payload or mismatched tag falls through to the
 * plain code block (ADR-049: fail harmlessly).
 *
 * The caret contract is the kernel default: in live mode the block renders as
 * a rich widget only when the caret is NOT inside it; editing the block shows
 * the raw fenced source directly.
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

/** A plugin may not shadow any alias of a built-in block language (ADR-049 §3).
 *  The reservation is derived from the descriptors, so a new alias cannot be
 *  claimable by a plugin while the built-in parser already owns it. */
export function isReservedBlockTag(tag: string): boolean {
  return blockLanguageForTag(tag) !== undefined;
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

/** Build a `BlockWidgetSpec` from a plugin's declarative `block-widget`
 *  payload. Returns `null` (with one warning) for an empty or reserved tag, so
 *  the factory itself can never produce a spec that shadows a first-party
 *  renderer (ADR-049 §3). */
export function pluginBlockWidgetSpec(
  config: PluginBlockWidgetConfig,
): BlockWidgetSpec | null {
  // Callers can bypass TypeScript (JSON, object literals), so widen once and
  // validate the runtime shape before building.
  const cfg = config as {
    tag?: unknown;
    className?: unknown;
    template?: unknown;
  };
  if (typeof cfg.tag !== "string" || !cfg.tag.trim()) {
    return rejectPluginExtension(
      "block-widget",
      "tag must be a non-empty string.",
    );
  }
  const tag = normalizeBlockTag(cfg.tag);
  const owner = blockLanguageForTag(tag);
  if (owner) {
    return rejectPluginExtension(
      "block-widget",
      `tag "${cfg.tag.trim()}" is reserved by the ${owner.id} block language.`,
    );
  }
  if (cfg.className !== undefined && typeof cfg.className !== "string") {
    return rejectPluginExtension(
      "block-widget",
      "className must be a string when present.",
    );
  }
  if (cfg.template !== undefined && typeof cfg.template !== "string") {
    return rejectPluginExtension(
      "block-widget",
      "template must be a string when present.",
    );
  }
  const className = cfg.className as string | undefined;
  const template = cfg.template as string | undefined;
  return {
    id: `plugin-block-${tag}`,
    theme: PLUGIN_BLOCK_THEME,
    claim: (probe) =>
      probe.node === "FencedCode" &&
      probe.info === tag &&
      probe.bodyLength > 0,
    span: (source) => ({ from: source.from, to: source.to }),
    height: () => 120,
    // The editor owns the caret: a click on the rendered block reveals the raw
    // source through `ui.reveal()`, and typing must reach the document.
    events: "editor",
    mount: (source, ui) => {
      // Measured root: CM6 reads border-box heights, so the transparent gap is
      // padding here, never a margin on `.cm-plugin-block` (README "Block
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
  // Root = the measured element. Vertical rhythm is padding, never margin:
  // HeightMap ignores margins and the caret desyncs (README "Block widget
  // geometry"; lint rule no-vertical-margin-in-editor-theme).
  ".cm-plugin-block-root": {
    padding: "0.5rem 0",
  },
  // The margin this replaced collapsed between two stacked widgets; padding
  // does not, so the follow-on root drops its top padding to keep one 0.5rem gap.
  ".cm-plugin-block-root + .cm-plugin-block-root": {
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
