/**
 * Split a (possibly expanded) template into its leading YAML frontmatter
 * block and the remaining body.
 *
 * Frontmatter is only recognized at the very first byte of a document
 * (`packages/editor/src/syntax/frontmatter.ts` requires `lineStart === 0`),
 * so template insertion must hoist a template's `---` block to the top of the
 * note rather than dropping it at the cursor where it would render as literal
 * text (ADR-015 research point 3: "the `---` must be byte-0").
 */
import type { SplitTemplate } from "../types";
import { splitLeadingFrontmatter } from "@workspace/editor/pure";

export function splitTemplateFrontmatter(template: string): SplitTemplate {
  const { frontmatter, body } = splitLeadingFrontmatter(template);
  if (!frontmatter) return { frontmatter: null, body };
  // Drop the trailing newline; keep the closing ---
  // Drop the single newline immediately following the closing fence from the body
  return {
    frontmatter: frontmatter.replace(/\r?\n$/, ""),
    body: body.replace(/^\r?\n/, ""),
  };
}
