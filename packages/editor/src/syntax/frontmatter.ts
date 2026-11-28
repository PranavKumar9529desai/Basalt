import type { MarkdownConfig } from "@lezer/markdown";
import { hasFrontmatterOpener } from "@workspace/editor/pure";
import { strictFenceLineText } from "../frontmatter/fence-line";

/**
 * Lezer-markdown extension that parses YAML frontmatter at the top of a document.
 *
 * Without this, `@lezer/markdown` treats the opening `---` as a ThematicBreak
 * (horizontal rule) and the closing `---` as a setext-heading underline,
 * breaking both the visual decoration and heading detection.
 *
 * When installed, the parser emits a `YAMLFrontMatter` node spanning from the
 * opening `---` through the closing `---` (inclusive). The decoration layer in
 * `frontmatter.ts` then picks up this node and applies the correct styling.
 *
 * Decoration-only claim: an unclosed block still emits a node through EOF so
 * draft editing stays styled. Widget, metadata, and save paths read
 * `frontmatterBounds` instead; this node carries no closing-fence guarantee.
 */
export const yamlFrontmatterExtension: MarkdownConfig = {
  defineNodes: [{ name: "YAMLFrontMatter", block: true }],
  parseBlock: [
    {
      name: "YAMLFrontMatter",
      // Run before HorizontalRule so the opening `---` is not stolen by the HR parser.
      before: "HorizontalRule",
      parse(cx, line) {
        // Frontmatter must start at the very beginning of the document.
        if (cx.lineStart !== 0 || !hasFrontmatterOpener(`${line.text}\n`)) {
          return false;
        }

        // Consume lines until we find the closing delimiter or reach EOF.
        while (cx.nextLine()) {
          if (strictFenceLineText(line.text)) {
            cx.nextLine(); // advance past the closing delimiter
            break;
          }
        }

        cx.addElement(cx.elt("YAMLFrontMatter", 0, cx.prevLineEnd()));
        return true;
      },
    },
  ],
};

