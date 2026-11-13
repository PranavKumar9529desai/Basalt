import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { Parser, SyntaxNode, Tree } from "@lezer/common";
import { createBasaltGrammar } from "../syntax/registry";
import { createBoundedCache } from "../lib/cache";

/**
 * Fragment parsing for inline-only containers (table cells).
 *
 * The document grammar would read a leading `---` as frontmatter and a leading
 * `#` as a heading; a cell is neither, so fragments are parsed with the
 * document-only manifests excluded and accepted only when the result is a
 * plain paragraph. Anything block-shaped stays literal text.
 */

let cachedParser: Parser | null = null;

function fragmentParser(): Parser {
  if (!cachedParser) {
    cachedParser = markdown({
      base: markdownLanguage,
      extensions: createBasaltGrammar({ scope: "fragment" }),
    }).language.parser;
  }
  return cachedParser;
}

/** Parsed trees are immutable; keying by cell text makes re-mounts cheap. */
const treeCache = createBoundedCache<Tree>(256, { contentKeyed: true });

interface InlineFragment {
  tree: Tree;
  /** Paragraph, or a standalone BlockMath (`$$…$$` alone in a cell). */
  node: SyntaxNode;
}

/**
 * Parse `text` as one inline fragment. Returns null when it does not parse as
 * a single paragraph (`# heading`, `- item`, `---`, an HTML block) — those are
 * not valid inside a cell and must render as literal source.
 */
export function parseInlineFragment(text: string): InlineFragment | null {
  if (!text) return null;
  let tree = treeCache.get(text);
  if (!tree) {
    tree = fragmentParser().parse(text);
    treeCache.set(text, tree);
  }
  const first = tree.topNode.firstChild;
  if (!first) return null;
  if (first.name !== "Paragraph" && first.name !== "BlockMath") return null;
  // A cell is inline-only: more than one block would be silently dropped, so
  // fall back to literal source instead.
  if (first.nextSibling) return null;
  return { tree, node: first };
}
