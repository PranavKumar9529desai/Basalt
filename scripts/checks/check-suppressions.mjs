#!/usr/bin/env node
/**
 * Suppression contract check.
 *
 * `// eslint-disable-next-line rule` is an instruction to every later reader:
 * "this rule does not apply here". Without a reason it is indistinguishable
 * from an accidental copy, and agents copy it — a suppressions file with no
 * explanations teaches the next edit that bypassing the rule is normal.
 *
 * Every `eslint-disable*` / `oxlint-disable*` comment must therefore carry a
 * reason after `--` (the ESLint convention):
 *
 *   // eslint-disable-next-line react-hooks/exhaustive-deps -- reads through a ref; deps are the ref identity
 *
 * Generated files are exempt (a generator's output is not a decision).
 *
 *   node scripts/checks/check-suppressions.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const ROOTS = ["apps/desktop/src", "packages"];
const EXTENSIONS = new Set([".ts", ".tsx", ".mjs"]);
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-bench",
  "dist-packages",
  "target",
  ".git",
]);
/** Files a tool wrote; their suppressions are the tool's, not ours. */
const GENERATED = [/routeTree\.gen\.ts$/, /\.gen\.ts$/, /asset-formats\.generated\.ts$/];

const DISABLE = /\b(?:eslint|oxlint)-disable(?:-next-line|-line)?\b/;
const REASON = /--\s+\S.{9,}$/;

/** @returns {string[]} */
function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (EXTENSIONS.has(path.extname(full)) && !GENERATED.some((re) => re.test(full))) {
      out.push(full);
    }
  }
  return out;
}

const violations = [];
let total = 0;

for (const relativeRoot of ROOTS) {
  for (const file of walk(path.join(root, relativeRoot))) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (!DISABLE.test(line)) return;
      total += 1;
      if (REASON.test(line)) return;
      violations.push(
        `${path.relative(root, file)}:${index + 1}  ${line.trim()}`,
      );
    });
  }
}

if (violations.length > 0) {
  console.error(
    `check-suppressions: ${violations.length} of ${total} suppressions have no reason.\n` +
      "Add `-- <why this rule does not apply here>` to each line:\n",
  );
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log(`check-suppressions: ${total} suppressions, all carry a reason`);
