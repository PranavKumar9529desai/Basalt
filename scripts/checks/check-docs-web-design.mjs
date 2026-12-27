#!/usr/bin/env node
/**
 * Docs-web design guardrails.
 *
 * The Astro docs site consumes Basalt's shipped token graph; it must not grow
 * raw color literals, legacy Docusaurus/Infima remnants, stale architecture
 * claims, or undocumented content pages.
 *
 *   node scripts/checks/check-docs-web-design.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const docsWeb = path.join(root, "apps/docs-web");
const srcDir = path.join(docsWeb, "src");
const contentDir = path.join(srcDir, "content/docs");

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
const TEXT_EXTENSIONS = new Set([
  ...CODE_EXTENSIONS,
  ".md",
  ".mdx",
  ".json",
  ".html",
  ".txt",
  ".yml",
  ".yaml",
]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".astro", ".git", "public", ".wrangler"]);
const LEFTOVER_PATTERNS = [
  { label: "Infima token", pattern: /--ifm-/ },
  { label: "Infima hero class", pattern: /hero--primary/ },
  { label: "Docusaurus package import", pattern: /@docusaurus\// },
  { label: "Docusaurus theme class", pattern: /theme-doc-/ },
];
const RAW_HEX = /(^|[^a-zA-Z0-9_-])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-zA-Z_-])/;
const RAW_COLOR_FN = /\b(?:rgba?|hsla?|oklch|oklab)\s*\(/i;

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

if (!existsSync(docsWeb)) {
  console.log("check-docs-web-design: apps/docs-web not present; skipping");
  process.exit(0);
}

if (!existsSync(srcDir)) {
  errors.push("apps/docs-web/src is missing");
}

// Legacy Docusaurus scaffold files must stay deleted.
for (const legacy of [
  "docusaurus.config.ts",
  "docusaurus.config.js",
  "sidebars.ts",
  "sidebars.js",
  ".docusaurus",
]) {
  if (existsSync(path.join(docsWeb, legacy))) {
    errors.push(`legacy Docusaurus artifact still present: apps/docs-web/${legacy}`);
  }
}

// 1. No raw color literals in CSS / Astro / TS source.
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
  });
}

// 2. No Docusaurus / Infima or stale architecture claims anywhere in the site.
const textFiles = walk(docsWeb, TEXT_EXTENSIONS);
for (const file of textFiles) {
  const text = readFileSync(file, "utf8");
  const rel = path.relative(root, file);
  text.split("\n").forEach((line, index) => {
    for (const { label, pattern } of LEFTOVER_PATTERNS) {
      if (pattern.test(line)) {
        errors.push(`${rel}:${index + 1} — Docusaurus/Infima leftover (${label})`);
      }
    }
    if (/react[\s-]+frontend/i.test(line)) {
      errors.push(`${rel}:${index + 1} — stale architectural claim "React frontend"`);
    }
  });
}

// 3. Every content page carries non-empty title and description frontmatter.
const contentFiles = walk(contentDir, new Set([".md", ".mdx"]));
if (contentFiles.length === 0) {
  errors.push("apps/docs-web/src/content/docs has no Markdown/MDX pages");
}
for (const file of contentFiles) {
  const rel = path.relative(root, file);
  const text = readFileSync(file, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) {
    errors.push(`${rel} — missing frontmatter block`);
    continue;
  }
  const frontmatter = match[1];
  const fieldValue = (name) => {
    const line = new RegExp(`^${name}:\\s*(.*)$`, "m").exec(frontmatter);
    if (!line) return "";
    let value = line[1].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
    return value;
  };
  if (!fieldValue("title")) {
    errors.push(`${rel} — frontmatter title is missing or empty`);
  }
  if (!fieldValue("description")) {
    errors.push(`${rel} — frontmatter description is missing or empty`);
  }
}

if (errors.length > 0) {
  console.error(`check-docs-web-design: ${errors.length} violation(s):`);
  for (const entry of errors) console.error(`  ${entry}`);
  process.exit(1);
}

console.log(
  `check-docs-web-design: ${codeFiles.length} source files clean, ` +
    `${textFiles.length} text files free of Docusaurus/Infima remnants, ` +
    `${contentFiles.length} content pages have title + description`,
);
