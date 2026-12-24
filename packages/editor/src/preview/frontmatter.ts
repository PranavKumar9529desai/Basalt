import { EditorView } from "@codemirror/view";
import {
  frontmatterBounds,
  hasFrontmatterOpener,
} from "@workspace/editor/pure";
import { strictFenceLineAt } from "../frontmatter/fence-line";
import type { DecorationCollector, DecorationContext } from "./types";

export const FRONTMATTER_THEME = EditorView.baseTheme({
  ".cm-line.cm-live-frontmatter": {
    backgroundColor: "transparent",
    color: "var(--sat-frontmatter-text, #94a3b8)",
    borderLeft:
      "2px solid color-mix(in oklch, var(--sat-text-muted) 22%, transparent)",
    paddingLeft: "10px",
  },
  ".cm-line.cm-live-frontmatter-fence": {
    color: "var(--sat-frontmatter-fence-color, #475569)",
    fontWeight: "600",
  },
  ".cm-live-frontmatter-key": {
    color: "var(--sat-frontmatter-key-color, var(--sat-accent-primary))",
  },
});

/**
 * Fallback: styles a frontmatter block at the top of the document when no
 * YAMLFrontMatter node was found in the tree. Fence spelling comes from the
 * strict shared scanner (BOM and `...` accepted, padded fences and four dashes
 * rejected); a closer on the final line yields no strict bounds.
 *
 * Bounded: a document starting with `---` but missing a closing fence must not
 * repaint (or scan) the whole note on every rebuild. The 200-line cap is
 * decoration policy; `frontmatterBounds` stays the authority on where the
 * block ends when a strict closer is present.
 */
export function handleFrontmatterFallback(
  ctx: DecorationContext,
  collector: DecorationCollector,
): void {
  const doc = ctx.state.doc;
  const text = doc.toString();
  if (!hasFrontmatterOpener(text)) return;

  const firstLine = doc.line(1);
  collector.addLineClass(firstLine.from, "cm-live-frontmatter");
  collector.addLineClass(firstLine.from, "cm-live-frontmatter-fence");

  const bounds = frontmatterBounds(text);
  const closerLine = bounds ? doc.lineAt(bounds.closeStart).number : 0;
  const lastLine = Math.min(doc.lines, 200, closerLine || doc.lines);
  for (let ln = 2; ln <= lastLine; ln++) {
    const line = doc.line(ln);
    collector.addLineClass(line.from, "cm-live-frontmatter");

    if (closerLine === ln && strictFenceLineAt(doc, ln)) {
      collector.addLineClass(line.from, "cm-live-frontmatter-fence");
      break;
    }

    const keyMatch = /^([a-zA-Z_][\w-]*)(\s*:)/.exec(line.text);
    if (keyMatch) {
      collector.addMark(
        line.from,
        line.from + keyMatch[1].length,
        "cm-live-frontmatter-key",
      );
    }
  }
}
