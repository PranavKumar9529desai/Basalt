#!/usr/bin/env node
/**
 * Context-doc budget and doc-fact gates.
 *
 * `AGENTS.md` loads into every session and `CONVENTIONS.md` is read before any
 * renderer change, so every line in them is re-sent on every request. Docs grow
 * until the model starts skipping the middle of them — measured in the studies
 * cited in CONVENTIONS §15: 100–150 line entry files beat comprehensive ones,
 * and Codex stops combining AGENTS.md files past 32 KiB.
 *
 * This check fails `bun run lint` when either file passes its byte cap, when a
 * relative doc link (or its `#anchor`) points at a heading that no longer
 * exists, when a `bun run <script>` named in AGENTS.md is absent from the
 * package it scopes to, when a cited `basalt/<rule>` is not exported by the
 * architecture plugin, or when two ADRs share a numeric prefix.
 *
 *   node scripts/checks/check-context-docs.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

const BUDGETS = [
  { file: "AGENTS.md", bytes: 16_384, lines: 220 },
  { file: "CONVENTIONS.md", bytes: 24_576, lines: 400 },
];

const BUN_RUN = /bun run ([a-z0-9:_-]+)/g;
const RULE_CITATION = /(?<![A-Za-z0-9_./-])basalt\/([a-z0-9-]+)/g;
const MARKDOWN_LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const ADR_FILE = /^(\d+)-.*\.md$/;

/** @returns {string[]} */
function checkBudget(file, maxBytes, maxLines) {
  const full = path.join(root, file);
  const { size } = statSync(full);
  const lines = readFileSync(full, "utf8").split("\n").length;
  const problems = [];
  if (size > maxBytes) {
    problems.push(
      `  ${file} is ${size} bytes (max ${maxBytes}) — move detail to docs/conventions/`,
    );
  }
  if (lines > maxLines) {
    problems.push(
      `  ${file} is ${lines} lines (max ${maxLines}) — move detail to docs/conventions/`,
    );
  }
  return problems;
}

/** @param {string} heading @returns {string} */
function slugify(heading) {
  const text = heading
    .replace(/<[^>]+>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`/g, "")
    .trim()
    .toLowerCase();
  return text.replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");
}

/** @param {string} full @returns {Set<string>} */
function headingSlugs(full) {
  const slugs = new Set();
  const seen = new Map();
  const lines = readFileSync(full, "utf8").split("\n");
  /** @param {string} text */
  const add = (text) => {
    const base = slugify(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  };
  let fence = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (fence === null) fence = marker[1][0];
      else if (line.includes(fence.repeat(3))) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const atx = line.match(/^#{1,6}\s+(.*?)\s*#*\s*$/);
    if (atx) {
      add(atx[1]);
      continue;
    }
    const next = lines[i + 1] ?? "";
    if (
      line.trim() &&
      !/^\s*(?:[#>\-+*|`])/.test(line) &&
      /^\s*(=+|-+)\s*$/.test(next)
    ) {
      add(line.trim());
    }
  }
  return slugs;
}

/** @param {string} text @returns {string} */
function blankFences(text) {
  let fence = null;
  return text
    .split("\n")
    .map((line) => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/);
      if (marker) {
        if (fence === null) fence = marker[1][0];
        else if (line.includes(fence.repeat(3))) fence = null;
        return "";
      }
      return fence === null ? line : "";
    })
    .join("\n");
}

/** @returns {string[]} */
function docFiles() {
  const extra = [];
  for (const dir of ["docs/conventions", "docs/agents"]) {
    for (const name of readdirSync(path.join(root, dir)).sort()) {
      if (name.endsWith(".md")) extra.push(`${dir}/${name}`);
    }
  }
  return ["AGENTS.md", "CONVENTIONS.md", "README.md", ...extra];
}

/** @param {string} file @returns {string[]} */
function checkLinks(file, cache) {
  const problems = [];
  const markdown = blankFences(readFileSync(path.join(root, file), "utf8"));
  const base = path.dirname(path.join(root, file));
  for (const match of markdown.matchAll(MARKDOWN_LINK)) {
    const target = match[1].replace(/^<|>$/g, "");
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) continue;
    const hash = target.indexOf("#");
    const pathPart = hash >= 0 ? target.slice(0, hash) : target;
    const anchor = hash >= 0 ? target.slice(hash + 1) : "";
    let full = path.join(root, file);
    if (pathPart) {
      if (!pathPart.endsWith(".md")) continue;
      let decoded = pathPart;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        decoded = pathPart;
      }
      full = path.resolve(base, decoded);
      if (!existsSync(full)) {
        problems.push(`  ${file}: link target missing — ${pathPart}`);
        continue;
      }
    }
    if (anchor) {
      if (!cache.has(full)) cache.set(full, headingSlugs(full));
      let decodedAnchor = anchor;
      try {
        decodedAnchor = decodeURIComponent(anchor);
      } catch {
        decodedAnchor = anchor;
      }
      if (!cache.get(full).has(decodedAnchor)) {
        problems.push(`  ${file}: link anchor missing — ${target}`);
      }
    }
  }
  return problems;
}

/** @param {string} relative @returns {Set<string>} */
function scriptNames(relative) {
  const pkg = JSON.parse(readFileSync(path.join(root, relative), "utf8"));
  return new Set(Object.keys(pkg.scripts ?? {}));
}

/** @returns {string[]} */
function checkScripts() {
  const problems = [];
  const rootScripts = scriptNames("package.json");
  const desktopScripts = scriptNames("apps/desktop/package.json");
  const reported = new Set();
  const lines = readFileSync(path.join(root, "AGENTS.md"), "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(BUN_RUN)) {
      const name = match[1];
      const rest = line.slice(match.index + match[0].length);
      const desktop =
        line.slice(0, match.index).includes("apps/desktop") ||
        /^\s*`?\s+in\s+`apps\/desktop`/.test(rest);
      const scripts = desktop ? desktopScripts : rootScripts;
      const where = desktop ? "apps/desktop/package.json" : "package.json";
      const key = `${where}:${name}`;
      if (!scripts.has(name) && !reported.has(key)) {
        reported.add(key);
        problems.push(
          `  AGENTS.md:${index + 1}: bun run ${name} is not a script in ${where}`,
        );
      }
    }
  }
  return problems;
}

/** @returns {Set<string>} */
function exportedRules() {
  const text = readFileSync(
    path.join(root, "oxlint-plugins/basalt-architecture.mjs"),
    "utf8",
  );
  const rulesAt = text.indexOf("rules:", text.indexOf("export default"));
  const open = text.indexOf("{", rulesAt);
  let depth = 0;
  let close = open;
  for (; close < text.length; close += 1) {
    if (text[close] === "{") depth += 1;
    else if (text[close] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const block = text.slice(open, close);
  return new Set([...block.matchAll(/"([a-z0-9-]+)":/g)].map((m) => m[1]));
}

/** @returns {string[]} */
function checkRules() {
  const problems = [];
  const rules = exportedRules();
  for (const file of ["AGENTS.md", "CONVENTIONS.md"]) {
    const text = readFileSync(path.join(root, file), "utf8");
    const reported = new Set();
    for (const match of text.matchAll(RULE_CITATION)) {
      const name = match[1];
      if (!rules.has(name) && !reported.has(name)) {
        reported.add(name);
        problems.push(
          `  ${file}: basalt/${name} is not exported by oxlint-plugins/basalt-architecture.mjs`,
        );
      }
    }
  }
  return problems;
}

/** @param {string} dir @returns {string[]} */
function adrFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...adrFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

/** @returns {string[]} */
function checkAdrUniqueness() {
  const byNumber = new Map();
  for (const full of adrFiles(path.join(root, "docs/adr"))) {
    const match = ADR_FILE.exec(path.basename(full));
    if (!match) continue;
    const number = Number.parseInt(match[1], 10);
    const relative = path.relative(root, full).split(path.sep).join("/");
    const list = byNumber.get(number) ?? [];
    list.push(relative);
    byNumber.set(number, list);
  }
  const problems = [];
  for (const number of [...byNumber.keys()].sort((a, b) => a - b)) {
    const list = byNumber.get(number);
    if (list.length > 1) {
      problems.push(`  duplicate ADR number ${number}: ${list.join(", ")}`);
    }
  }
  return problems;
}

let problems = [];
for (const { file, bytes, lines } of BUDGETS) {
  problems = problems.concat(checkBudget(file, bytes, lines));
}

const headingCache = new Map();
for (const file of docFiles()) {
  problems = problems.concat(checkLinks(file, headingCache));
}
problems = problems.concat(checkScripts(), checkRules(), checkAdrUniqueness());

if (problems.length > 0) {
  console.error("Context docs:\n" + problems.join("\n"));
  process.exit(1);
}