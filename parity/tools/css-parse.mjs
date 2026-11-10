/**
 * Minimal CSS custom-property parser + var() resolver, shared by the parity
 * tools. No dependencies. Formulas and unresolved chains are reported, never
 * guessed.
 */

/**
 * @param {string} src
 * @returns {{ selector: string, prop: string, value: string, line: number }[]}
 */
export function parseText(src) {
  const out = [];
  const stack = [];
  let i = 0;
  let line = 1;
  let buf = "";
  let bufLine = 1;
  let quote = null;

  while (i < src.length) {
    const c = src[i];
    if (c === "\n") {
      line += 1;
      buf += c;
      i += 1;
      continue;
    }
    if (quote) {
      buf += c;
      if (c === "\\") {
        buf += src[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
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
    if (c === "{") {
      stack.push(buf.trim().replace(/\s+/g, " "));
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
      const decl = buf.trim();
      const colon = decl.indexOf(":");
      if (colon > 0) {
        const prop = decl.slice(0, colon).trim();
        if (prop.startsWith("--")) {
          out.push({
            selector: stack.join(" "),
            prop,
            value: decl
              .slice(colon + 1)
              .trim()
              .replace(/\s+/g, " "),
            line: bufLine,
          });
        }
      }
      buf = "";
      i += 1;
      bufLine = line;
      continue;
    }
    buf += c;
    i += 1;
  }
  return out;
}

/** Later declarations win, in stylesheet order. */
export function cascade(decls, selectors) {
  const map = new Map();
  for (const d of decls) {
    if (!selectors.includes(d.selector)) continue;
    map.set(d.prop, { value: d.value, selector: d.selector, line: d.line });
  }
  return map;
}

const FORMULA =
  /^(?:color-mix|calc|min|max|clamp|oklch|oklab|oklch|color|hsl|hsla|rgb|rgba|hwb|lab|lch)\(/i;

/**
 * Follow var() chains for one token.
 * @returns {{ value: string|null, kind: "literal"|"formula"|"unresolved"|"cyclic", chain: string[] }}
 */
export function resolveToken(token, map, seen = new Set()) {
  const entry = map.get(token);
  if (!entry) return { value: null, kind: "unresolved", chain: [token] };
  if (seen.has(token)) {
    return { value: null, kind: "cyclic", chain: [...seen, token] };
  }
  seen.add(token);

  let value = entry.value;
  const chain = [token];

  for (let guard = 0; guard < 12; guard += 1) {
    const match =
      /var\(\s*(--[a-z0-9-]+)\s*(?:,([^()]*(?:\([^()]*\)[^()]*)*))?\)/i.exec(
        value,
      );
    if (!match) break;
    const [, ref, fallback] = match;
    const next = resolveToken(ref, map, new Set(seen));
    chain.push(ref);
    const replacement =
      next.value ?? (fallback ? fallback.trim() : "/* unresolved */");
    value = `${value.slice(0, match.index)}${replacement}${value.slice(match.index + match[0].length)}`;
  }

  const kind = FORMULA.test(value.trim())
    ? "formula"
    : value.includes("/* unresolved */")
      ? "unresolved"
      : "literal";
  return { value, kind, chain };
}
