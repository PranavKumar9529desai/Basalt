/**
 * Pure frontmatter string utilities.
 * Zero external dependencies — safe for entry bundle evaluation.
 */

const LEADING_FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---/;

/** Whether the content starts with a YAML frontmatter block. */
export function hasLeadingFrontmatter(content: string): boolean {
  return LEADING_FRONTMATTER_RE.test(content);
}

/**
 * Split a document into its leading YAML frontmatter block and the remaining
 * body. Returns `null` for frontmatter when no block is present.
 */
export function splitLeadingFrontmatter(
  content: string,
): { frontmatter: string | null; body: string } {
  const m = LEADING_FRONTMATTER_RE.exec(content);
  if (!m) return { frontmatter: null, body: content };
  const block = m[0].replace(/\r?\n$/, "");
  return { frontmatter: block, body: content.slice(m[0].length) };
}
