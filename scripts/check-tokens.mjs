#!/usr/bin/env node
/**
 * Token contract check.
 *
 * Every `var(--sat-*)` referenced in app, package, and stylesheet sources must
 * exist in the generated globals.css. An undefined custom property silently
 * computes to nothing (colour falls back to inherit, background to
 * transparent), which is invisible in tests and in review — this check makes
 * it a hard failure.
 *
 *   node scripts/check-tokens.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const GLOBALS = path.join(root, "packages/ui/src/styles/globals.css");
const SOURCE_ROOTS = ["apps", "packages", "plugins"];
const EXTENSIONS = new Set([".ts", ".tsx", ".css"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-packages", "target", ".git"]);

const defined = new Set(
  [...readFileSync(GLOBALS, "utf8").matchAll(/(--sat-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
);

/** @returns {string[]} */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
      continue;
    }
    if (EXTENSIONS.has(path.extname(full))) out.push(full);
  }
  return out;
}

const missing = new Map();
for (const sourceRoot of SOURCE_ROOTS) {
  const dir = path.join(root, sourceRoot);
  let files;
  try {
    files = walk(dir);
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/var\((--sat-[a-z0-9-]+)/g)) {
      if (defined.has(match[1])) continue;
      const rel = path.relative(root, file);
      if (!missing.has(match[1])) missing.set(match[1], new Set());
      missing.get(match[1]).add(rel);
    }
  }
}

if (missing.size === 0) {
  console.log(`check-tokens: ${defined.size} tokens defined, 0 undefined references`);
  process.exit(0);
}

console.error(`check-tokens: ${missing.size} undefined token(s) referenced:`);
for (const [token, files] of [...missing].sort()) {
  console.error(`  ${token}  ← ${[...files].join(", ")}`);
}
console.error("\nDefine them in packages/theme/tokens/{semantic,component}.json and run:");
console.error("  bun run --cwd packages/theme build.ts");
process.exit(1);
