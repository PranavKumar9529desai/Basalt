import { tags as t } from "@lezer/highlight";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

/**
 * Delimiter identity is compared by reference while Lezer resolves markers
 * (`part.type == close.type`), so this object must be a module constant — a
 * fresh literal per `==` would never pair.
 */
const HighlightDelim = { resolve: "Highlight", mark: "HighlightMark" };

/** char code of '=' */
const EQUALS = 61;

/**
 * Extends the Lezer Markdown parser to recognize ==highlight== spans.
 *
 * Uses Lezer's delimiter pairing API (`addDelimiter`, like the math config) and
 * therefore inherits its scope: inline parsing runs over one *leaf block*, so a
 * highlight pairs across soft line breaks inside a paragraph and stops at a
 * blank line (which ends the leaf). Nested inline tokens (inline math `$E=mc^2$`,
 * `**bold**`, `*italic*`, `[[wikilinks]]`, …) are still parsed recursively as
 * proper child nodes.
 *
 * A closer stranded on a line of its own is only parseable because
 * `syntax/setext-guard.ts` keeps a line of exactly `==` from becoming a setext
 * H1 underline (ADR-102); that guard, not this config, owns the block-level
 * rule. The pairing scope itself is ADR-103.
 *
 * Defines two nodes:
 *   - `Highlight`: the full `==text==` span
 *   - `HighlightMark`: the `==` delimiter tokens
 */
export const highlightExtension: MarkdownConfig = {
  defineNodes: [
    { name: "Highlight", style: t.special(t.string) },
    { name: "HighlightMark", style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: "Highlight",
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS) return -1;
        // Open and close both: the delimiter engine decides which `==` of a
        // pair resolves, so a closer may sit on a later line. An unmatched
        // delimiter resolves to nothing (`==unclosed` stays plain text).
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, true, true);
      },
      after: "Emphasis",
    },
  ],
};
