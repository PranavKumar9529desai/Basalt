import { tags as t } from "@lezer/highlight";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

/**
 * Obsidian block ids: a trailing `^id` token on a line. Typed here so live
 * preview can style/hide it and link resolution can find the block. The
 * parser only claims `^` at a word boundary with a non-empty alphanumeric id
 * that ends the line — `E = mc^2` and prose carets stay plain text.
 */
export const blockIdExtension: MarkdownConfig = {
  defineNodes: [{ name: "BlockId", style: t.meta }],
  parseInline: [
    {
      name: "BlockId",
      before: "Link",
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== 94) return -1; // '^'
        const prev = pos > 0 ? cx.char(pos - 1) : 10;
        if (prev !== 32 && prev !== 9 && prev !== 10) return -1;
        let i = pos + 1;
        while (i < cx.end) {
          const ch = cx.char(i);
          if (ch === 10 || ch === 32 || ch === 9) break;
          i++;
        }
        if (i === pos + 1) return -1;
        const id = cx.slice(pos + 1, i);
        if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) return -1;
        // A block id is a line suffix: only whitespace may follow it.
        for (let j = i; j < cx.end; j++) {
          const ch = cx.char(j);
          if (ch === 10) break;
          if (ch !== 32 && ch !== 9) return -1;
        }
        return cx.addElement(cx.elt("BlockId", pos, i));
      },
    },
  ],
};
