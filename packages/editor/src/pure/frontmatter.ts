/**
 * Pure frontmatter string utilities.
 * Zero external dependencies — safe for entry bundle evaluation.
 *
 * One strict grammar mirrors `crates/basalt-types/src/frontmatter_bounds.rs`:
 * a single leading BOM, an exact `---\n` / `---\r\n` opener, and a later line
 * whose text is exactly `---` or `...` followed by a newline. Offsets are
 * UTF-16 indices into the original string; Rust byte offsets shift by two for
 * a BOM and by one per non-ASCII code point.
 *
 * Decoration-only callers can stay permissive about fence lines, but callers
 * that parse metadata or save notes share these bounds so both languages
 * agree on where YAML ends and the body begins.
 */

const BOM = "\uFEFF";

export interface FrontmatterBounds {
  openEnd: number;
  closeStart: number;
  bodyStart: number;
}

/** True for an exact fence line, as CodeMirror's `Line.text` reports it. */
export function strictFenceLine(lineText: string): boolean {
  return lineText === "---" || lineText === "...";
}

/** Whether `text` starts with a strict opener, whether or not it closes. */
export function hasFrontmatterOpener(text: string): boolean {
  const head = text.startsWith(BOM) ? text.slice(1) : text;
  return head.startsWith("---\n") || head.startsWith("---\r\n");
}

/** Strict leading frontmatter bounds, or `null` when no block is well-formed. */
export function frontmatterBounds(text: string): FrontmatterBounds | null {
  if (!hasFrontmatterOpener(text)) return null;
  const bom = text.startsWith(BOM) ? 1 : 0;
  const head = text.slice(bom);
  const openEnd = bom + (head.startsWith("---\r\n") ? 5 : 4);

  let search = openEnd;
  for (;;) {
    const nl = text.indexOf("\n", search);
    if (nl < 0) return null;
    const lineEnd = nl > search && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
    if (strictFenceLine(text.slice(search, lineEnd))) {
      return { openEnd, closeStart: search, bodyStart: nl + 1 };
    }
    search = nl + 1;
  }
}

/** Whether the content starts with a closed strict frontmatter block. */
export function hasLeadingFrontmatter(content: string): boolean {
  return frontmatterBounds(content) !== null;
}

/**
 * Split a document into its leading strict YAML block and the remaining body.
 * The block keeps both fences; the body starts just after the closer's newline.
 * Returns `null` for frontmatter when no block is present.
 */
export function splitLeadingFrontmatter(
  content: string,
): { frontmatter: string | null; body: string } {
  const bounds = frontmatterBounds(content);
  if (!bounds) return { frontmatter: null, body: content };
  return {
    frontmatter: content.slice(0, bounds.closeStart + 3),
    body: content.slice(bounds.bodyStart),
  };
}
