import { forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { defineBlockWidget, blockHostFacet } from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { buildPreviewState } from "../../src/preview/collector";
import { rebuildPreview } from "../../src/preview/live-preview";
import { ensureCompleteParse } from "../_helpers/force-complete-parse";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import { renderInlineText } from "../../src/markdown";
import type { EditorConfig } from "../../src/types";

/**
 * Parity harness: render the same markdown in every container and expose the
 * DOM plus the static renderer's unhandled-node set. The matrix test is the
 * executable contract; a construct missing from a container fails here.
 */

export type ContainerId =
  | "body"
  | "reading"
  | "heading"
  | "list"
  | "blockquote"
  | "callout"
  | "callout-nested"
  | "table-cell"
  | "table-header";

const config: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
  resolveAsset: (target) =>
    target === "photo.png" ? "asset:///vault/photo.png" : null,
};

const TRAILER = "\n\nafter";

function prefixLines(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => prefix + line)
    .join("\n");
}

function template(container: ContainerId, markdown: string): string {
  switch (container) {
    case "heading":
      return `# ${markdown}${TRAILER}`;
    case "list":
      return `- ${markdown}${TRAILER}`;
    case "blockquote":
      return `${prefixLines(markdown, "> ")}${TRAILER}`;
    case "callout":
      return `> [!note] Title\n${prefixLines(markdown, "> ")}${TRAILER}`;
    case "callout-nested":
      return `> [!note] Outer\n> > [!tip] Inner\n${prefixLines(markdown, "> > ")}${TRAILER}`;
    default:
      return `${markdown}${TRAILER}`;
  }
}

export interface Rendered {
  el: HTMLElement;
  unhandled: Set<string>;
  destroy(): void;
}

function mountEditor(doc: string, reading: boolean): Rendered {
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.indexOf("after") },
    extensions: reading ? readingExtensions(config) : createEditorExtensions(config),
  });
  // ViewPlugin constructors read the tree at mount time. Finish the parse on
  // the state first so task/inline decorations are built from the whole doc.
  ensureCompleteParse(state);
  const view = new EditorView({ state });
  // Window-mode builds decorate from whatever tree exists at that instant.
  // CodeMirror's state-init parse uses a 20 ms budget, which can stop mid-doc
  // under full-suite CPU contention; nodes past that frontier (nested block
  // math, callout tables, footnote refs) are absent from the collector. Parse
  // the rest synchronously, let forceParsing commit the advanced tree, then
  // rebuild decorations before the DOM is asserted.
  if (!forceParsing(view, view.state.doc.length, 10_000)) {
    throw new Error(
      `[parity harness] Lezer parse did not reach end of document: ${JSON.stringify(doc)}`,
    );
  }
  view.dispatch({ effects: rebuildPreview.of(null) });
  return {
    el: view.dom as HTMLElement,
    unhandled: new Set(),
    destroy: () => view.destroy(),
  };
}

function mountTable(markdown: string, header: boolean): Rendered {
  const escaped = markdown.replace(/\|/g, "\\|");
  const doc = header
    ? `| ${escaped} | y |\n|---|---|\n| z | w |`
    : `| x | y |\n|---|---|\n| ${escaped} | w |`;
  const host = {
    resolveAsset: (target: string) =>
      target === "photo.png" ? "asset:///vault/photo.png" : null,
  };
  const state = testMarkdownFixture(doc, {
    renderMode: "reading",
    extensions: [defineBlockWidget(tableBlockSpec), blockHostFacet.of(host)],
  }).state;
  const preview = buildPreviewState(state, false, 10_000);
  const view = new EditorView({ state });
  let el: HTMLElement | null = null;
  preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
    const widget = mountableWidget(deco.spec);
    if (widget?.descriptor?.specId === "table-block" && widget.toDOM) {
      el = widget.toDOM(view);
    }
  });
  view.destroy();
  if (!el) throw new Error("table widget did not mount");

  const unhandled = new Set<string>();
  const scratch = document.createElement("div");
  scratch.appendChild(renderInlineText(markdown, { host, unhandled }));
  return { el, unhandled, destroy: () => undefined };
}

interface MountableWidget {
  descriptor?: { specId?: string };
  toDOM?(view: EditorView): HTMLElement;
}

/** Narrow an opaque decoration spec to the kernel widget shape. */
function mountableWidget(spec: unknown): MountableWidget | null {
  if (typeof spec !== "object" || spec === null || !("widget" in spec)) {
    return null;
  }
  const widget = spec.widget;
  if (typeof widget !== "object" || widget === null) return null;
  if (!("toDOM" in widget) || typeof widget.toDOM !== "function") return null;
  return widget as MountableWidget;
}

export function renderIn(container: ContainerId, markdown: string): Rendered {
  if (container === "table-cell") return mountTable(markdown, false);
  if (container === "table-header") return mountTable(markdown, true);
  return mountEditor(template(container, markdown), container === "reading");
}
