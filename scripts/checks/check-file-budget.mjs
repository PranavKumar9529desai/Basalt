#!/usr/bin/env node
/**
 * File-budget ledger check.
 *
 * `basalt/max-file-lines` (oxlint plugin) can only see ONE file per invocation,
 * so it cannot enforce an invariant across a ledger. This script closes that
 * gap and runs as part of `bun run lint`:
 *
 *   1. Every ledger entry must still exist and must not have grown.
 *   2. Every entry whose file is now within budget must be deleted (the ledger
 *      may only shrink — a stale entry silently re-raises the ceiling).
 *   3. No non-test renderer file may exceed the budget without an entry.
 *
 * The ledger itself lives in the oxlint plugin so there is exactly one source of
 * truth; this script parses it.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PLUGIN = path.join(ROOT, "oxlint-plugins", "basalt-architecture.mjs");
const RENDERER = path.join(ROOT, "apps", "desktop", "src", "renderer");

const BUDGET = 500;

const pluginSource = readFileSync(PLUGIN, "utf8");
const ledgerBlock = pluginSource.match(
  /const FILE_BUDGET_LEDGER = new Map\(\[([\s\S]*?)\]\);/,
);
if (!ledgerBlock) {
  console.error("check-file-budget: FILE_BUDGET_LEDGER not found in the oxlint plugin");
  process.exit(1);
}

const ledger = new Map();
// Strip line comments before scanning so commented-out entries cannot be read as
// live ones; tolerate single or double quotes.
const ledgerSource = ledgerBlock[1].replace(/\/\/.*$/gm, "");
for (const match of ledgerSource.matchAll(/\[\s*["']([^"']+)["']\s*,\s*(\d+)\s*\]/g)) {
  ledger.set(match[1], Number(match[2]));
}

/**
 * Line count matching oxlint's `node.loc.end.line`: the line of the last token.
 * `wc -l` and `split("\n")` disagree with it for files whose final newline is
 * absent or doubled, which made the `warn` rule and this check cite different
 * numbers for the same file.
 */
const countLines = (file) => {
  const text = readFileSync(file, "utf8");
  if (text.length === 0) return 0;
  return text.replace(/\n+$/, "").split("\n").length;
};

const errors = [];

for (const [entry, recorded] of ledger) {
  const file = path.join(RENDERER, entry.replace(/^\//, ""));
  let actual;
  try {
    actual = countLines(file);
  } catch {
    errors.push(`${entry}: ledger entry points at a missing file — delete it`);
    continue;
  }
  if (actual > recorded) {
    errors.push(
      `${entry}: grew from ${recorded} to ${actual} lines. Split it, or raise the pinned entry deliberately.`,
    );
  }
  if (actual <= BUDGET) {
    errors.push(
      `${entry}: is now ${actual} lines (<= ${BUDGET}) — remove its ledger entry so it cannot grow back unnoticed.`,
    );
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.[cm]?[jt]sx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

for (const file of walk(RENDERER)) {
  const relative = `/${path.relative(RENDERER, file).split(path.sep).join("/")}`;
  if (ledger.has(relative)) continue;
  const lines = countLines(file);
  if (lines > BUDGET) {
    errors.push(
      `${relative}: ${lines} lines exceeds the ${BUDGET}-line budget and is not in the ledger.`,
    );
  }
}

if (errors.length > 0) {
  console.error("check-file-budget: FAILED");
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `check-file-budget: ${ledger.size} pinned file(s), no growth, no unlisted offenders`,
);
