#!/usr/bin/env node
/**
 * Context-doc budget.
 *
 * `AGENTS.md` loads into every session and `CONVENTIONS.md` is read before any
 * renderer change, so every line in them is re-sent on every request. Docs grow
 * until the model starts skipping the middle of them — measured in the studies
 * cited in CONVENTIONS §15: 100–150 line entry files beat comprehensive ones,
 * and Codex stops combining AGENTS.md files past 32 KiB.
 *
 * This check fails `bun run lint` when either file passes its byte cap, and when
 * a relative doc link points at a file that no longer exists (a dangling pointer
 * costs a failed read instead of a rule).
 *
 *   node scripts/checks/check-context-docs.mjs
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

const BUDGETS = [
  { file: "AGENTS.md", bytes: 16_384, lines: 220 },
  { file: "CONVENTIONS.md", bytes: 24_576, lines: 400 },
];

const LINK = /\]\(\.{0,2}\/?([^)#]+\.md)(?:#[^)]*)?\)/g;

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

/** @returns {string[]} */
function checkLinks(file) {
  const problems = [];
  const markdown = readFileSync(path.join(root, file), "utf8");
  const base = path.dirname(path.join(root, file));
  for (const match of markdown.matchAll(LINK)) {
    const target = path.resolve(base, match[1]);
    if (!existsSync(target)) {
      problems.push(`  ${file}: link target missing — ${match[1]}`);
    }
  }
  return problems;
}

let problems = [];
for (const { file, bytes, lines } of BUDGETS) {
  problems = problems.concat(checkBudget(file, bytes, lines), checkLinks(file));
}

if (problems.length > 0) {
  console.error("Context docs:\n" + problems.join("\n"));
  process.exit(1);
}
