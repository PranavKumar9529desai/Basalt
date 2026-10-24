import type { EditorState } from "@codemirror/state";
import type { BlockWidgetEnv } from "../../src/block-widgets/registry";
import { renderModeFacet } from "../../src/preview/render-mode";
import { frontmatterParserFacet } from "../../src/block-widgets/frontmatter-block";
import { drawingSvgFacet } from "../../src/facets";
import { isTableInRawMode } from "../../src/block-widgets/table-state";
import { isEmbedInRawMode } from "../../src/input/embed-state";

/** Narrow widget env for tests that call `spec.parse(node, env)` directly. */
export function makeWidgetEnv(
  state: EditorState,
  window = { from: 0, to: state.doc.length },
): BlockWidgetEnv {
  const doc = state.doc;
  return {
    renderMode: state.facet(renderModeFacet) === "reading" ? "reading" : "live",
    headPos: state.selection.main.head,
    docLength: doc.length,
    window,
    text: (from, to) => doc.sliceString(from, to ?? doc.length),
    lineAt: (pos) => doc.lineAt(pos),
    frontmatterParser: state.facet(frontmatterParserFacet),
    hasDrawingSvg: Boolean(state.facet(drawingSvgFacet)),
    tableRawMode: (from, to) => isTableInRawMode(state, from, to),
    embedRawMode: (from, to) => isEmbedInRawMode(state, from, to),
  };
}
