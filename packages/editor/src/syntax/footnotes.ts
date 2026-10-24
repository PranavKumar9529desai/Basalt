import { tags as t } from "@lezer/highlight";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

/**
 * Minimal footnote syntax: inline references `[^id]` become a typed node so
 * live preview can hide the brackets and style the reference. Definitions
 * (`[^id]: text`) are recognised as line classes by the preview walk; there is
 * no auto-numbered footnote list yet (that needs a document-level renderer).
 */
export const footnoteExtension: MarkdownConfig = {
  defineNodes: [
    { name: "FootnoteRef", style: t.link },
    { name: "FootnoteMark", style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: "FootnoteRef",
      before: "Link",
      parse(cx: InlineContext, next: number, pos: number): number {
        // `[^` → 91, 94
        if (next !== 91 || cx.char(pos + 1) !== 94) return -1;
        for (let i = pos + 2; i < cx.end; i++) {
          const ch = cx.char(i);
          if (ch === 93) {
            return cx.addElement(
              cx.elt("FootnoteRef", pos, i + 1, [
                cx.elt("FootnoteMark", pos, pos + 2),
                cx.elt("FootnoteMark", i, i + 1),
              ]),
            );
          }
          if (ch === 10) break;
        }
        return -1;
      },
    },
  ],
};
