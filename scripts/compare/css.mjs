/**
 * Minimal, dependency-free CSS declaration extractor.
 *
 * Purpose: pull every custom-property declaration out of a real-world
 * stylesheet (Obsidian's 668 KB app.css, or our generated globals.css) with
 * its selector and 1-based source line, so comparisons are anchored to bytes
 * instead of memory.
 *
 * Not a full CSS parser: it walks enough of the grammar to be correct on
 * comments, quoted strings (including `url("…;…")`), at-rule blocks and
 * nesting. It never evaluates anything.
 */

/**
 * @typedef {{ selector: string, prop: string, value: string, line: number }} Declaration
 */

/**
 * Advance `i` past a quoted string starting at `i`.
 * @param {string} src
 * @param {number} i
 * @returns {number} index just after the closing quote
 */
function skipString(src, i) {
  const quote = src[i];
  i += 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    i += 1;
  }
  return i;
}

/**
 * Extract every `--custom-property` declaration from a stylesheet.
 *
 * @param {string} src
 * @param {{ prefix?: string }} [options] only keep props starting with `prefix`
 * @returns {Declaration[]}
 */
export function extractCustomProperties(src, options = {}) {
  const { prefix = "--" } = options;
  /** @type {Declaration[]} */
  const out = [];

  /** Stack of open block preludes; index 0 is the top level. */
  const stack = [""];
  let buf = "";
  let bufLine = 1;
  let line = 1;
  let i = 0;

  while (i < src.length) {
    const c = src[i];

    if (c === "\n") {
      line += 1;
      buf += c;
      i += 1;
      continue;
    }

    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      const chunk = src.slice(i, end === -1 ? src.length : end + 2);
      line += (chunk.match(/\n/g) ?? []).length;
      i = end === -1 ? src.length : end + 2;
      continue;
    }

    if (c === '"' || c === "'") {
      const end = skipString(src, i);
      buf += src.slice(i, end);
      line += (src.slice(i, end).match(/\n/g) ?? []).length;
      i = end;
      continue;
    }

    if (c === "{") {
      stack.push(buf.trim());
      buf = "";
      i += 1;
      bufLine = line;
      continue;
    }

    if (c === "}") {
      stack.pop();
      buf = "";
      i += 1;
      bufLine = line;
      continue;
    }

    if (c === ";") {
      emit(buf, bufLine);
      buf = "";
      i += 1;
      bufLine = line;
      continue;
    }

    buf += c;
    i += 1;
  }

  return out;

  /**
   * @param {string} raw
   * @param {number} atLine
   */
  function emit(raw, atLine) {
    const decl = raw.trim();
    const colon = decl.indexOf(":");
    if (colon < 0) return;
    const prop = decl.slice(0, colon).trim();
    if (!prop.startsWith(prefix)) return;
    const value = decl
      .slice(colon + 1)
      .trim()
      .replace(/\s+/g, " ");
    out.push({
      selector: stack[stack.length - 1].replace(/\s+/g, " "),
      prop,
      value,
      line: atLine,
    });
  }
}

/**
 * Group declarations by custom-property name, keeping every definition site.
 *
 * @param {Declaration[]} decls
 * @returns {Map<string, Declaration[]>}
 */
export function groupByName(decls) {
  /** @type {Map<string, Declaration[]>} */
  const map = new Map();
  for (const d of decls) {
    const list = map.get(d.prop);
    if (list) list.push(d);
    else map.set(d.prop, [d]);
  }
  return map;
}
