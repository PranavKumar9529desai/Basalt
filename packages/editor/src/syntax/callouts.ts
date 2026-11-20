import type { MarkdownConfig } from "@lezer/markdown";
import { CALLOUT_LEAF_RE } from "../preview/callout-data";

/**
 * Callout header paragraph boundary.
 *
 * CommonMark merges a callout header with the following blockquote lines into
 * one paragraph, because neither a GFM table nor display math may interrupt a
 * paragraph. Obsidian treats the header as callout metadata and renders the
 * body as a fresh block; ending the header's leaf after one line gives the
 * same boundary without a new node type.
 *
 * Only a blockquote's first-line-shaped leaf qualifies: the header starts the
 * paragraph and has not accumulated another line yet.
 */
export const calloutHeaderExtension: MarkdownConfig = {
  parseBlock: [
    {
      name: "CalloutHeaderBoundary",
      endLeaf(cx, _line, leaf) {
        return (
          cx.parentType().name === "Blockquote" &&
          !leaf.content.includes("\n") &&
          CALLOUT_LEAF_RE.test(leaf.content)
        );
      },
      before: "FencedCode",
    },
  ],
};
