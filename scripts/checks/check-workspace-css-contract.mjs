#!/usr/bin/env node
/**
 * Workspace CSS contract check (ADR-0139).
 *
 * Four source-level rules over the imperative workspace chrome:
 *
 * 1. `.workspace-leaf` declares `contain: strict` — a leaf is a containment
 *    boundary, so a hidden or stacked pane never forces layout/paint work
 *    across the whole tree.
 * 2. No duplicate identical selector blocks in `workspace.css` within the
 *    same at-rule context. The same selector under `@media` (or another
 *    nesting context) is a legitimate override and is not flagged.
 * 3. No raw Obsidian CSS variables in the workspace sheets. Colour, type and
 *    geometry come from `--sat-*` tokens only; the names below are the
 *    Obsidian spellings that must never leak back in.
 * 4. `appRuntime.ts` does not import `tab-chrome.css`; tab chrome is painted
 *    by `workspace.css` descendant scoping, not by a second sheet.
 *
 * The per-string functions are pure so unit tests can feed fixtures without
 * touching repo files.
 *
 *   node scripts/checks/check-workspace-css-contract.mjs [--root <dir>]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

export const WORKSPACE_CSS_PATH =
  "apps/desktop/src/renderer/features/workspace/styles/workspace.css";
export const DND_CSS_PATH =
  "apps/desktop/src/renderer/features/workspace/dnd/dnd.css";
export const APP_RUNTIME_PATH = "apps/desktop/src/renderer/app-shell/appRuntime.ts";

/** Obsidian variable spellings banned from the workspace sheets. */
export const FORBIDDEN_OBSIDIAN_VARIABLES = [
  "--header-height",
  "--divider-color",
  "--divider-color-hover",
  "--divider-width",
  "--divider-width-hover",
  "--frame-right-space",
  "--tab-curve",
  "--tab-width",
  "--tab-max-width",
  "--tab-stacked-pane-width",
  "--tab-stacked-header-width",
  "--tab-stacked-shadow",
  "--ribbon-width",
  "--tab-outline-color",
  "--tab-outline-width",
  "--tab-background-active",
  "--tab-inner-background-hover",
  "--tab-text-color",
  "--tab-text-color-active",
  "--tab-text-color-focused",
  "--tab-text-color-focused-active",
  "--tab-text-color-focused-active-current",
  "--tab-divider-color",
  "--background-primary",
  "--background-secondary",
  "--color-accent",
];

/**
 * Replace comments with spaces (newlines preserved) so line numbers in
 * problems still point at the real source lines.
 * @param {string} css
 * @returns {string}
 */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (block) =>
    block.replace(/[^\n]/g, " "),
  );
}

/**
 * @param {string} text
 * @returns {(index: number) => number} 1-based line number for an offset
 */
function lineLocator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** @param {string} selector @returns {string} */
function normalizeSelector(selector) {
  return selector.replace(/\s+/g, " ").trim();
}

/**
 * Parse a stylesheet into flat rules. At-rule blocks (`@media`, `@keyframes`,
 * …) become the nesting context of the rules inside them; style-rule bodies
 * are captured verbatim.
 * @param {string} css
 * @returns {{ selector: string, context: string, body: string, line: number }[]}
 */
export function parseCssRules(css) {
  const text = stripComments(css);
  const lineOf = lineLocator(text);
  const rules = [];
  const stack = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /[\s;]/.test(text[i])) i += 1;
    if (i >= text.length) break;
    const start = i;
    while (i < text.length && text[i] !== "{" && text[i] !== ";" && text[i] !== "}") {
      i += 1;
    }
    const prelude = text.slice(start, i).trim();
    if (i >= text.length) break;
    if (text[i] === ";") {
      i += 1;
      continue;
    }
    if (text[i] === "}") {
      stack.pop();
      i += 1;
      continue;
    }
    i += 1; // consume "{"
    if (prelude.startsWith("@")) {
      stack.push(normalizeSelector(prelude));
      continue;
    }
    const bodyStart = i;
    let depth = 1;
    while (i < text.length && depth > 0) {
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}") depth -= 1;
      i += 1;
    }
    rules.push({
      selector: normalizeSelector(prelude),
      context: stack.join(" > "),
      body: text.slice(bodyStart, i - 1),
      line: lineOf(start),
    });
  }
  return rules;
}

/**
 * Split a selector list on top-level commas (commas inside `()` or `[]`,
 * e.g. `:is(.a, .b)`, do not split).
 * @param {string} selector
 * @returns {string[]}
 */
function splitSelectorList(selector) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of selector) {
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Parse a declaration block into `property: value` pairs (values whitespace-
 * normalized, trailing `!important` dropped).
 * @param {string} body
 * @returns {Map<string, string>}
 */
function parseDeclarations(body) {
  const declarations = new Map();
  let depth = 0;
  let current = "";
  const flush = () => {
    const colon = current.indexOf(":");
    if (colon > 0) {
      const property = current.slice(0, colon).trim().toLowerCase();
      const value = current
        .slice(colon + 1)
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\s*!important$/, "");
      if (property) declarations.set(property, value);
    }
    current = "";
  };
  for (const ch of body) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === ";" && depth === 0) flush();
    else current += ch;
  }
  flush();
  return declarations;
}

/**
 * `.workspace-leaf` (top level) declares `contain: strict`.
 * @param {string} css @param {string} label
 * @returns {string[]}
 */
export function checkLeafContainment(css, label) {
  const problems = [];
  const leafRules = parseCssRules(css).filter(
    (rule) =>
      rule.context === "" &&
      splitSelectorList(rule.selector).includes(".workspace-leaf"),
  );
  if (leafRules.length === 0) {
    problems.push(
      `WORKSPACE_CSS_LEAF_CONTAINMENT: ${label} has no top-level .workspace-leaf rule; it must declare "contain: strict"`,
    );
    return problems;
  }
  const contained = leafRules.some(
    (rule) => parseDeclarations(rule.body).get("contain") === "strict",
  );
  if (!contained) {
    const actual = leafRules
      .map((rule) => parseDeclarations(rule.body).get("contain"))
      .find((value) => value !== undefined);
    problems.push(
      `WORKSPACE_CSS_LEAF_CONTAINMENT: ${label}:${leafRules[0].line} .workspace-leaf ${
        actual === undefined
          ? 'does not declare "contain"'
          : `declares "contain: ${actual}"`
      }; expected "contain: strict"`,
    );
  }
  return problems;
}

/**
 * No identical selector repeated within one nesting context.
 * @param {string} css @param {string} label
 * @returns {string[]}
 */
export function checkDuplicateSelectors(css, label) {
  const problems = [];
  const firstSeen = new Map();
  for (const rule of parseCssRules(css)) {
    const key = `${rule.context}\n${rule.selector}`;
    const firstLine = firstSeen.get(key);
    if (firstLine !== undefined) {
      problems.push(
        `WORKSPACE_CSS_DUPLICATE_SELECTOR: ${label}:${rule.line} duplicate selector "${rule.selector}"${
          rule.context ? ` in ${rule.context}` : ""
        } (first defined at line ${firstLine}); merge the blocks`,
      );
    } else {
      firstSeen.set(key, rule.line);
    }
  }
  return problems;
}

const OBSIDIAN_VARIABLE_PATTERN = new RegExp(
  `(?<![\\w-])(${FORBIDDEN_OBSIDIAN_VARIABLES.join("|")})(?![\\w-])`,
  "g",
);

/**
 * No raw Obsidian variables (uses or definitions) outside comments.
 * @param {string} css @param {string} label
 * @returns {string[]}
 */
export function checkObsidianVariables(css, label) {
  const problems = [];
  const lines = stripComments(css).split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    for (const match of lines[index].matchAll(OBSIDIAN_VARIABLE_PATTERN)) {
      problems.push(
        `WORKSPACE_CSS_OBSIDIAN_VARIABLE: ${label}:${index + 1} raw Obsidian variable "${match[1]}" is banned in workspace chrome; use a --sat-* token`,
      );
    }
  }
  return problems;
}

const TAB_CHROME_IMPORT_PATTERN =
  /\b(?:from\s*|import\s*\(?\s*)["']([^"']*tab-chrome\.css)["']/g;

/**
 * `appRuntime.ts` imports no `tab-chrome.css`.
 * @param {string} source @param {string} label
 * @returns {string[]}
 */
export function checkTabChromeImport(source, label) {
  const problems = [];
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    for (const match of lines[index].matchAll(TAB_CHROME_IMPORT_PATTERN)) {
      problems.push(
        `WORKSPACE_TAB_CHROME_IMPORT: ${label}:${index + 1} imports "${match[1]}"; tab chrome is painted by workspace.css descendant scoping, not a second sheet`,
      );
    }
  }
  return problems;
}

/**
 * All CSS-contract problems for one repo snapshot (pure; tests pass strings).
 * @param {{ workspaceCss: string, dndCss: string, appRuntimeSource: string }} sources
 * @returns {string[]}
 */
export function checkWorkspaceCssContractFromSources(sources) {
  return [
    ...checkLeafContainment(sources.workspaceCss, WORKSPACE_CSS_PATH),
    ...checkDuplicateSelectors(sources.workspaceCss, WORKSPACE_CSS_PATH),
    ...checkObsidianVariables(sources.workspaceCss, WORKSPACE_CSS_PATH),
    ...checkObsidianVariables(sources.dndCss, DND_CSS_PATH),
    ...checkTabChromeImport(sources.appRuntimeSource, APP_RUNTIME_PATH),
  ];
}

/** @param {string} root @returns {string[]} */
export function checkWorkspaceCssContract(root) {
  const read = (relative) => readFileSync(path.join(root, relative), "utf8");
  return checkWorkspaceCssContractFromSources({
    workspaceCss: read(WORKSPACE_CSS_PATH),
    dndCss: read(DND_CSS_PATH),
    appRuntimeSource: read(APP_RUNTIME_PATH),
  });
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-workspace-css-contract: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }

  const problems = checkWorkspaceCssContract(root);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`check-workspace-css-contract: ${problem}`);
    }
    return 1;
  }
  console.log(
    "check-workspace-css-contract: OK (.workspace-leaf contain: strict, no duplicate selectors, no Obsidian variables, no tab-chrome import)",
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
