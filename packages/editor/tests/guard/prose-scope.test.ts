/**
 * One owner for rendered note prose (spec #430).
 *
 * These are executable contracts, not stylistic preferences:
 *  1. the prose recipe lives in one marked section of the design-system
 *     stylesheet, reachable only through the .sat-prose content scope;
 *  2. every default in it has zero specificity, so widget chrome wins by
 *     cascade order instead of an arms race;
 *  3. no native-element typography rule exists outside it, and the retired
 *     ambient .cm-editor .cm-content / .sat-html selectors stay retired;
 *  4. the Markdown-line headings and the prose headings declare the same
 *     typography, so one surface cannot drift from the other.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path, { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The jsdom project does not expose a file: import.meta.url, so locate the
// repo root from the test runner's working directory (packages/editor).
const repoRoot = [process.cwd(), resolve(process.cwd(), "..")].find((dir) =>
  existsSync(resolve(dir, "packages/ui/src/styles/editor.css")),
);
if (!repoRoot) throw new Error("cannot locate packages/ui/src/styles/editor.css");
const cssPath = resolve(repoRoot, "packages/ui/src/styles/editor.css");
const srcRoot = resolve(repoRoot, "packages/editor/src");
const css = readFileSync(cssPath, "utf8");

const START = "/* ==== prose-scope:start ==== */";
const END = "/* ==== prose-scope:end ==== */";

/** Elements the prose recipe owns. Keep in sync with the recipe. */
const PROSE_ELEMENTS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "strong",
  "em",
  "del",
  "ins",
  "mark",
  "sub",
  "sup",
  "a",
  "ul",
  "ol",
  "li",
  "blockquote",
  "code",
  "pre",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "caption",
  "img",
  "video",
  "figure",
  "figcaption",
  "hr",
  "details",
  "summary",
  "abbr",
]);

const TYPOGRAPHY = [
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "color",
];

function stripComments(input: string): string {
  return input.replace(/\/\*[\s\S]*?\*\//g, "");
}

function rules(input: string): Array<{ selector: string; body: string }> {
  const found: Array<{ selector: string; body: string }> = [];
  for (const match of stripComments(input).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    if (selector) found.push({ selector, body: match[2] });
  }
  return found;
}

function sectionBounds(): { start: number; end: number } {
  const start = css.indexOf(START);
  const end = css.indexOf(END);
  if (start < 0 || end < 0 || end < start) {
    throw new Error("the prose-scope section sentinels are missing or inverted");
  }
  if (css.indexOf(START, start + 1) >= 0 || css.indexOf(END, end + 1) >= 0) {
    throw new Error("the prose-scope section sentinels must each appear once");
  }
  return { start, end };
}

/** Remove every :where(...) group (balanced), leaving only the combinators and
 *  anything that would contribute specificity. */
function stripWhere(selector: string): string {
  let out = "";
  let depth = 0;
  for (let i = 0; i < selector.length; i += 1) {
    if (depth === 0 && selector.startsWith(":where(", i)) {
      depth = 1;
      i += ":where(".length - 1;
      continue;
    }
    const ch = selector[i];
    if (depth > 0) {
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function hasSpecificity(selector: string): boolean {
  const rest = stripWhere(selector);
  return /[.#[\]a-z:]/i.test(rest);
}

function declarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of body.split(";")) {
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const key = decl.slice(0, colon).trim().toLowerCase();
    const value = decl.slice(colon + 1).replace(/\s+/g, " ").trim();
    if (key) out[key] = value;
  }
  return out;
}

function ruleBody(selector: string): string {
  const rule = rules(css).find((candidate) => candidate.selector === selector);
  if (!rule) throw new Error(`missing rule: ${selector}`);
  return rule.body;
}

/** The last compound of a selector group, with pseudo-classes/elements removed. */
function subjectOf(group: string): string {
  const last = group.split(/[\s>+~]+/).filter(Boolean).pop() ?? "";
  return last.replace(/::?[a-z-]+(?:\([^)]*\))?/gi, "").trim();
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [full] : [];
  });
}

describe("prose content scope", () => {
  it("keeps the content recipe in one marked section", () => {
    const { start, end } = sectionBounds();
    const body = css.slice(start + START.length, end);
    expect(body.trim().length).toBeGreaterThan(0);
    // One section only: a second copy of the recipe is the split this removes.
    expect(css.split(START)).toHaveLength(2);
  });

  it("roots every rule at .sat-prose with zero specificity", () => {
    const { start, end } = sectionBounds();
    const body = css.slice(start + START.length, end);
    const sectionRules = rules(body);
    expect(sectionRules.length).toBeGreaterThan(20);
    for (const rule of sectionRules) {
      expect(rule.selector.startsWith(":where(.sat-prose"), rule.selector).toBe(
        true,
      );
      expect(hasSpecificity(rule.selector), rule.selector).toBe(false);
    }
  });

  it("lets no native-element typography rule live outside the section", () => {
    const { start, end } = sectionBounds();
    const outside =
      css.slice(0, start) + css.slice(end + END.length);
    for (const rule of rules(outside)) {
      for (const group of rule.selector.split(",")) {
        const subject = subjectOf(group.trim());
        if (!PROSE_ELEMENTS.has(subject)) continue;
        const declared = Object.keys(declarations(rule.body));
        const typography = declared.filter((key) =>
          TYPOGRAPHY.includes(key),
        );
        expect(
          typography,
          `${rule.selector} styles <${subject}> outside the prose scope`,
        ).toEqual([]);
      }
    }
  });

  it("retires the ambient content selectors and their module", () => {
    expect(css).not.toContain(".cm-editor .cm-content");
    expect(css).not.toContain(".sat-html");
    for (const file of sourceFiles(srcRoot)) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toContain(".cm-editor .cm-content");
      expect(text, file).not.toContain(".sat-html");
    }
  });
});

describe("prose heading parity", () => {
  for (let level = 1; level <= 6; level += 1) {
    it(`h${level} declares the same typography on both surfaces`, () => {
      const prose = declarations(
        ruleBody(`:where(.sat-prose) :where(h${level})`),
      );
      const line = declarations(ruleBody(`.cm-line.cm-live-heading-${level}`));
      for (const property of TYPOGRAPHY) {
        expect(prose[property], `h${level} ${property}`).toBeTruthy();
        expect(prose[property], `h${level} ${property}`).toBe(
          line[property],
        );
      }
    });
  }
});
