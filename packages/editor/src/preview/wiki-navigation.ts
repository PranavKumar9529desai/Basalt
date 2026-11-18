import type { EditorView } from "@codemirror/view";
import { EditorView as View } from "@codemirror/view";
import type { LeafMode } from "@workspace/utils";
import { openLinkFacet } from "../block-widgets/query-facets";
import type { WikiLinkTarget } from "../syntax/wiki-target";
import { findSubpathOffset } from "./subpath";

/**
 * Navigate a parsed wiki-link target. Same-note `[[#Heading]]` links scroll
 * locally; all other paths go through the open-note dispatch with the
 * subpath. Shared by the live-preview click handler and the reading-mode
 * link handler so the two cannot drift.
 */
export function navigateWikiTarget(
  view: EditorView,
  target: WikiLinkTarget,
  mode: LeafMode,
): void {
  if (!target.path) {
    const offset = findSubpathOffset(view.state, target.subpath ?? "");
    if (offset !== null) {
      view.dispatch({
        selection: { anchor: offset },
        effects: View.scrollIntoView(offset, { y: "start" }),
      });
    }
    return;
  }
  view.state
    .facet(openLinkFacet)
    ?.(target.path, { mode, subpath: target.subpath });
}
