#!/usr/bin/env node
/**
 * Context-doc budget and doc-fact gates.
 *
 * `AGENTS.md` + `ARCHITECTURE.md` load into every session and `CONVENTIONS.md`
 * is read before any renderer change, so every line in them is re-sent on every
 * request. Docs grow until the model starts skipping the middle of them —
 * measured in the studies cited in CONVENTIONS §15: 100–150 line entry files
 * beat comprehensive ones, and Codex stops combining AGENTS.md files past
 * 32 KiB.
 *
 * This check fails `bun run lint` when a budget passes its cap, when a relative
 * doc link (or its `#anchor`) points at a heading that no longer exists, when
 * a `bun run <script>` named in steering/skill docs is absent from the package
 * it scopes to, when a cited `basalt/<rule>` is not exported and enabled by the
 * architecture plugin, or when two ADRs share a numeric prefix.
 *
 * A fixture root can be supplied with `--root <dir>`.
 *
 *   node scripts/checks/check-context-docs.mjs
 *   node scripts/checks/check-context-docs.mjs --root /tmp/context-fixture
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

const BUDGETS = [
  { file: "AGENTS.md", bytes: 16_384, lines: 220 },
  { file: "ARCHITECTURE.md", bytes: 24_576, lines: 360 },
  { file: "CONVENTIONS.md", bytes: 24_576, lines: 400 },
];
const COMBINED_BUDGET = {
  files: ["AGENTS.md", "ARCHITECTURE.md"],
  bytes: 32_768,
};

const BUN_RUN =
  /bun run (?:--cwd\s+([A-Za-z0-9_./-]+)\s+)?([a-z0-9][a-z0-9:_-]*)/g;
const CD_SCOPE = /\bcd\s+([A-Za-z0-9_./-]+)\s*&&\s*`?\s*$/g;
const RULE_CITATION = /(?<![A-Za-z0-9_./-])basalt\/([a-z0-9-]+)/g;
const MARKDOWN_LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const ADR_FILE = /^(\d+)-.*\.md$/;
const ROOT_DOCS = [
  "AGENTS.md",
  "ARCHITECTURE.md",
  "CONVENTIONS.md",
  "GLOSSARY.md",
  "README.md",
  "docs/adr/README.md",
];
const DOC_DIRS = ["docs/conventions", "docs/agents", "docs/architecture"];

/** @param {string[]} argv */
function cliRoot(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root" || !argv[i + 1]) {
      throw new Error("usage: check-context-docs.mjs [--root <dir>]");
    }
    root = path.resolve(argv[i + 1]);
    i += 1;
  }
  return root;
}

/** @returns {string[]} */
function walkFiles(dir, match) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, match));
    else if (entry.isFile() && match(entry.name)) out.push(full);
  }
  return out;
}

/** @param {string} root @returns {string[]} */
function docFiles(root) {
  const files = ROOT_DOCS.filter((file) => existsSync(path.join(root, file)));
  for (const dir of DOC_DIRS) {
    const full = path.join(root, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full).sort()) {
      if (name.endsWith(".md")) files.push(`${dir}/${name}`);
    }
  }
  for (const full of walkFiles(
    path.join(root, ".agents/skills"),
    (name) => name === "SKILL.md",
  )) {
    files.push(path.relative(root, full).split(path.sep).join("/"));
  }
  return files;
}

/** @returns {string[]} */
function checkBudget(root, file, maxBytes, maxLines) {
  const full = path.join(root, file);
  if (!existsSync(full)) return [`  ${file} is missing`];
  const { size } = statSync(full);
  const lines = readFileSync(full, "utf8").split("\n").length;
  const problems = [];
  if (size > maxBytes) {
    problems.push(
      `  ${file} is ${size} bytes (max ${maxBytes}) — move detail to lazy docs`,
    );
  }
  if (lines > maxLines) {
    problems.push(
      `  ${file} is ${lines} lines (max ${maxLines}) — move detail to lazy docs`,
    );
  }
  return problems;
}

/** @returns {string[]} */
function checkCombinedBudget(root) {
  const sizes = COMBINED_BUDGET.files.map((file) => {
    const full = path.join(root, file);
    return existsSync(full) ? statSync(full).size : 0;
  });
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (total > COMBINED_BUDGET.bytes) {
    return [
      `  ${COMBINED_BUDGET.files.join(" + ")} are ${total} bytes combined (max ${COMBINED_BUDGET.bytes}) — move detail to lazy docs`,
    ];
  }
  return [];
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

/** @param {string} text @returns {string} */
function blankCode(text) {
  return blankFences(text).replace(/(`+)([\s\S]*?)\1/g, (match) =>
    match.replace(/[^\n]/g, " "),
  );
}

/** @returns {string[]} */
function checkLinks(root, file, cache) {
  const problems = [];
  const markdown = blankCode(readFileSync(path.join(root, file), "utf8"));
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

/** @param {string} root @param {string} dir @returns {Set<string> | null} */
function scriptNames(root, dir) {
  const relative = dir === "." ? "package.json" : `${dir}/package.json`;
  const full = path.join(root, relative);
  if (!existsSync(full)) return null;
  try {
    const pkg = JSON.parse(readFileSync(full, "utf8"));
    return new Set(Object.keys(pkg.scripts ?? {}));
  } catch {
    return null;
  }
}

/** @returns {string[]} */
function checkScripts(root, files) {
  const problems = [];
  const cache = new Map();
  const reported = new Set();
  for (const file of files) {
    const lines = readFileSync(path.join(root, file), "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      for (const match of line.matchAll(BUN_RUN)) {
        const explicitDir = match[1];
        const name = match[2];
        const before = line.slice(0, match.index);
        const rest = line.slice(match.index + match[0].length);
        let dir = explicitDir;
        if (!dir) {
          const cd = [...before.matchAll(CD_SCOPE)].at(-1);
          if (cd) dir = cd[1];
        }
        if (!dir && /^\s*`?\s+in\s+`?apps\/desktop`?(?![A-Za-z0-9_-])/.test(rest)) {
          dir = "apps/desktop";
        }
        if (!dir) dir = ".";
        const where = dir === "." ? "package.json" : `${dir}/package.json`;
        if (!cache.has(dir)) cache.set(dir, scriptNames(root, dir));
        const scripts = cache.get(dir);
        const key = `${where}:${name}`;
        if (reported.has(key)) continue;
        if (scripts === null) {
          reported.add(key);
          problems.push(
            `  ${file}:${index + 1}: bun run ${name} scopes to missing ${where}`,
          );
        } else if (!scripts.has(name)) {
          reported.add(key);
          problems.push(
            `  ${file}:${index + 1}: bun run ${name} is not a script in ${where}`,
          );
        }
      }
    }
  }
  return problems;
}

/** @param {string} text @returns {string} */
function stripJsonComments(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inString) {
      out += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") out += "\n";
        i += 1;
      }
      i += 1;
      continue;
    }
    out += char;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

/** @param {string} root @returns {Set<string>} */
function exportedRules(root) {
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

/** @param {string} root @returns {Set<string>} */
function enabledRules(root) {
  const text = readFileSync(path.join(root, ".oxlintrc.json"), "utf8");
  const config = JSON.parse(stripJsonComments(text));
  const enabled = new Set();
  for (const [key, value] of Object.entries(config.rules ?? {})) {
    const match = /^basalt\/([a-z0-9-]+)$/.exec(key);
    if (!match) continue;
    const level = Array.isArray(value) ? value[0] : value;
    if (typeof level === "string" && level.toLowerCase() !== "off") {
      enabled.add(match[1]);
    }
  }
  return enabled;
}

/** @returns {string[]} */
function checkRules(root, files) {
  const problems = [];
  const exported = exportedRules(root);
  const enabled = enabledRules(root);
  const reported = new Set();
  for (const file of files) {
    const text = readFileSync(path.join(root, file), "utf8");
    for (const match of text.matchAll(RULE_CITATION)) {
      const name = match[1];
      if (!exported.has(name)) {
        const key = `${file}:${name}:exported`;
        if (!reported.has(key)) {
          reported.add(key);
          problems.push(
            `  ${file}: basalt/${name} is not exported by oxlint-plugins/basalt-architecture.mjs`,
          );
        }
        continue;
      }
      if (!enabled.has(name)) {
        const key = `${file}:${name}:enabled`;
        if (!reported.has(key)) {
          reported.add(key);
          problems.push(
            `  ${file}: basalt/${name} is not enabled in .oxlintrc.json`,
          );
        }
      }
    }
  }
  return problems;
}

/** @param {string} dir @returns {string[]} */
function adrFiles(dir) {
  if (!existsSync(dir)) return [];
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
function checkAdrUniqueness(root) {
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

const root = cliRoot(process.argv.slice(2));
let problems = [];
for (const { file, bytes, lines } of BUDGETS) {
  problems = problems.concat(checkBudget(root, file, bytes, lines));
}
problems = problems.concat(checkCombinedBudget(root));

const files = docFiles(root);
const headingCache = new Map();
for (const file of files) {
  problems = problems.concat(checkLinks(root, file, headingCache));
}
problems = problems.concat(
  checkScripts(root, files),
  checkRules(root, files),
  checkAdrUniqueness(root),
);

if (problems.length > 0) {
  console.error("Context docs:\n" + problems.join("\n"));
  process.exit(1);
}
