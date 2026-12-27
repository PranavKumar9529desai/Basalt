#!/usr/bin/env node
/**
 * Landing site (`apps/web`) design guardrails.
 *
 * Enforces the same token & accuracy discipline as `check-docs-web-design.mjs`:
 * - zero raw hex colors or raw color functions in `apps/web/src/**`
 * - zero stale claims ("React frontend", unverified "10x faster than Obsidian")
 *
 *   node scripts/checks/check-web-design.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const webApp = path.join(root, "apps/web");
const srcDir = path.join(webApp, "src");

const CODE_EXTENSIONS = new Set([
  ".css",
  ".astro",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".astro", ".git", "public", ".wrangler"]);
const RAW_HEX =
  /(^|[^a-zA-Z0-9_-])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-zA-Z_-])/;
const RAW_COLOR_FN = /\b(?:rgba?|hsla?|oklch|oklab)\s*\(/i;
const FORBIDDEN_CLAIMS = [
  { label: 'stale "React frontend" claim', pattern: /react[\s-]+frontend/i },
  { label: 'unarchived "N× faster than Obsidian" claim', pattern: /\b\d+\s*[x×]\s+faster\s+than\s+obsidian\b/i },
];

function walk(dir, extensions, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, extensions, out);
    } else if (extensions.has(path.extname(full))) {
      out.push(full);
    }
  }
  return out;
}

const errors = [];

if (!existsSync(webApp)) {
  console.log("check-web-design: apps/web not present; skipping");
  process.exit(0);
}

if (!existsSync(srcDir)) {
  errors.push("apps/web/src is missing");
}

const codeFiles = walk(srcDir, CODE_EXTENSIONS);
for (const file of codeFiles) {
  const text = readFileSync(file, "utf8");
  const rel = path.relative(root, file);
  text.split("\n").forEach((line, index) => {
    if (RAW_HEX.test(line)) {
      errors.push(`${rel}:${index + 1} — raw hex color literal (${line.trim().slice(0, 120)})`);
    }
    if (RAW_COLOR_FN.test(line)) {
      errors.push(`${rel}:${index + 1} — raw color function (${line.trim().slice(0, 120)})`);
    }
    for (const { label, pattern } of FORBIDDEN_CLAIMS) {
      if (pattern.test(line)) {
        errors.push(`${rel}:${index + 1} — forbidden claim (${label})`);
      }
    }
  });
}

if (errors.length > 0) {
  console.error(`check-web-design: ${errors.length} violation(s):`);
  for (const entry of errors) console.error(`  ${entry}`);
  process.exit(1);
}

console.log(`check-web-design: ${codeFiles.length} source files clean`);
