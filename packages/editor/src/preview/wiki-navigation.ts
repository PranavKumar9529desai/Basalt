import type { EditorView } from "@codemirror/view";
import type { LeafMode } from "@workspace/utils/pure";
import { openLinkFacet } from "../block-widgets/query-facets";
import type { WikiLinkTarget } from "../syntax/wiki-links";
import { revealSubpathInView } from "./subpath";

/**
 * Navigate a parsed wiki-link target. Same-note `[[#Heading]]` links reveal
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
    revealSubpathInView(view, target.subpath ?? "");
    return;
  }
  view.state
    .facet(openLinkFacet)
    ?.(target.path, { mode, subpath: target.subpath });
}
