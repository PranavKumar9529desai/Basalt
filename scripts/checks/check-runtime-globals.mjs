#!/usr/bin/env node
/**
 * Runtime-globals contract gate (ADR-0149 G8).
 *
 * `window.__basalt*` / `globalThis.__basalt*` (and any ad-hoc `__*` global
 * property) is dev/bench-only infrastructure owned by `HostDevBridge`, with
 * one early-IPC handoff (`__basaltStart`) stamped by index.html before module
 * evaluation. First-party source must not read or write such globals directly.
 *
 * Allowed exceptions:
 *   - `apps/desktop/src/renderer/shared/dev/hostDevBridge.ts` (the bridge);
 *   - the `__basaltStart` one-shot early-IPC handoff in `index.html`,
 *     `main.ts`, and `shared/benchmarks/tti/marks.ts`;
 *   - the dev-only graph parity page (`features/graph/parity/harness.ts`).
 *
 *   node scripts/checks/check-runtime-globals.mjs [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-bench", "dist-packages", "target", ".git"]);
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

const GLOBAL_ROOTS = new Set(["window", "globalThis", "self"]);
const ALLOWED_GLOBAL_FILES = new Map([
  ["apps/desktop/src/renderer/shared/dev/hostDevBridge.ts", null],
  ["apps/desktop/src/renderer/features/graph/parity/harness.ts", null],
  ["apps/desktop/src/renderer/main.ts", new Set(["__basaltStart"])],
  ["apps/desktop/src/renderer/shared/benchmarks/tti/marks.ts", new Set(["__basaltStart"])],
]);
const EARLY_HANDOFF_HTML = "apps/desktop/src/renderer/index.html";

function walk(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (SOURCE_EXTENSIONS.has(path.extname(full))) out.push(full);
  }
  return out;
}

function parse(file) {
  const source = readFileSync(file, "utf8");
  const ext = path.extname(file);
  const kind =
    ext === ".tsx" || ext === ".jsx"
      ? ts.ScriptKind.TSX
      : ext === ".js" || ext === ".mjs" || ext === ".cjs"
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

function propertyName(node) {
  if (!node) return null;
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function isGlobalRoot(node) {
  return Boolean(node) && ts.isIdentifier(node) && GLOBAL_ROOTS.has(node.text);
}

export function checkRuntimeGlobals(root) {
  const problems = [];
  const files = [];
  walk(path.join(root, "apps/desktop/src/renderer"), files);
  walk(path.join(root, "packages"), files);
  for (const file of files) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (TEST_FILE.test(rel)) continue;
    const allowed = ALLOWED_GLOBAL_FILES.get(rel);
    if (ALLOWED_GLOBAL_FILES.has(rel) && allowed === null) continue;
    const sourceFile = parse(file);
    const report = (node, name) => {
      if (allowed?.has(name)) return;
      problems.push(
        `RUNTIME_GLOBAL: ${rel} accesses global "${name}" directly (use HostDevBridge; only __basaltStart early-IPC handoff is exempt)`,
      );
    };
    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node) && isGlobalRoot(node.expression)) {
        const name = propertyName(node.name);
        if (name?.startsWith("__")) report(node, name);
      } else if (ts.isElementAccessExpression(node) && isGlobalRoot(node.expression)) {
        const name = propertyName(node.argumentExpression);
        if (name?.startsWith("__")) report(node, name);
      } else if (
        ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken) &&
        ts.isPropertyAccessExpression(node.left) &&
        isGlobalRoot(node.left.expression)
      ) {
        const name = propertyName(node.left.name);
        if (name?.startsWith("__")) report(node.left, name);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  const htmlPath = path.join(root, EARLY_HANDOFF_HTML);
  if (existsSync(htmlPath)) {
    const html = readFileSync(htmlPath, "utf8");
    for (const match of html.matchAll(/\b(?:window|globalThis|self)\.(__[A-Za-z0-9_]+)/g)) {
      if (match[1] === "__basaltStart") continue;
      problems.push(
        `RUNTIME_GLOBAL: ${EARLY_HANDOFF_HTML} accesses global "${match[1]}" directly (only __basaltStart early-IPC handoff is exempt)`,
      );
    }
  }
  return problems;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-runtime-globals: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }
  const problems = checkRuntimeGlobals(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-runtime-globals: ${problem}`);
    return 1;
  }
  console.log("check-runtime-globals: OK (dev/bench globals stay behind HostDevBridge)");
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
