#!/usr/bin/env node
/**
 * Pure-leaf graph check (ADR-0150).
 *
 * Pure leaf package entrypoints must never reach React, react-dom,
 * `@ui-sdk/react`, or a React-bearing TSX module through runtime imports.
 * React hooks/components belong only behind explicit `/react` subpaths.
 *
 * Workspace package exports are resolved from each package.json `exports`
 * map so the check follows the same graph the bundler and typechecker see.
 *
 *   node scripts/checks/check-pure-leaf-graph.mjs [--root <dir>]
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/** Pure leaf entrypoints checked on every run. */
export const PURE_LEAF_ENTRIES = [
  "@workspace/app-api",
  "@workspace/platform",
  "@workspace/platform/direct-wire",
  "@workspace/theme/manifest",
  "@workspace/theme/palette",
  "@workspace/utils",
  "@workspace/utils/pure",
  "@workspace/commands",
  "@workspace/commands/pure",
  "@workspace/keybindings",
  "@workspace/keybindings/pure",
  "@workspace/icons",
  "@workspace/views",
  "@workspace/views/contracts",
  "@workspace/ui",
];

const BANNED_MODULE =
  /^(?:react(?:\/|$)|react-dom(?:\/|$)|@ui-sdk\/react(?:\/|$))/;

const SOURCE_FILE_RE = /\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/;
const TSX_FILE_RE = /\.(?:tsx|jsx)$/;

function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const bindings = clause.namedBindings;
  return (
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function isTypeOnlyExport(node) {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

function runtimeSpecifiers(file) {
  const source = readFileSync(file, "utf8");
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    TSX_FILE_RE.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers = new Set();
  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !isTypeOnlyImport(node)
    ) {
      specifiers.add(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !isTypeOnlyExport(node)
    ) {
      specifiers.add(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...specifiers];
}

function resolveFile(base) {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.cts`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.cjs`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.js"),
    path.join(base, "index.jsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function pickExportTarget(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  for (const condition of [
    "import",
    "browser",
    "module",
    "default",
    "require",
  ]) {
    if (condition in value) {
      const target = pickExportTarget(value[condition]);
      if (target) return target;
    }
  }
  return undefined;
}

function lookupExport(exportsField, subpath) {
  if (typeof exportsField === "string") {
    return subpath === "." ? exportsField : undefined;
  }
  if (!exportsField || typeof exportsField !== "object") return undefined;
  if (subpath in exportsField) return pickExportTarget(exportsField[subpath]);
  for (const [pattern, value] of Object.entries(exportsField)) {
    if (!pattern.includes("*")) continue;
    const star = pattern.indexOf("*");
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (
      subpath.startsWith(prefix) &&
      subpath.endsWith(suffix) &&
      subpath.length >= prefix.length + suffix.length
    ) {
      const matched = subpath.slice(
        prefix.length,
        subpath.length - suffix.length,
      );
      const target = pickExportTarget(value);
      if (typeof target === "string") return target.replace("*", matched);
    }
  }
  const hasSubpathKeys = Object.keys(exportsField).some((key) =>
    key.startsWith("."),
  );
  if (subpath === "." && !hasSubpathKeys) return pickExportTarget(exportsField);
  return undefined;
}

function resolveWorkspaceSpecifier(root, specifier) {
  const parts = specifier.split("/");
  const packageName = parts[1];
  if (!packageName) return undefined;
  const pkgJsonPath = path.join(root, "packages", packageName, "package.json");
  if (!existsSync(pkgJsonPath)) return undefined;
  const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const subpath = parts.length > 2 ? `./${parts.slice(2).join("/")}` : ".";
  let target = lookupExport(pkg.exports, subpath);
  if (!target && subpath === ".") target = pkg.main;
  if (!target) return undefined;
  return (
    resolveFile(path.resolve(path.dirname(pkgJsonPath), target)) ?? undefined
  );
}

function resolveSpecifier(root, fromFile, specifier) {
  if (BANNED_MODULE.test(specifier)) return { kind: "banned" };
  if (specifier.startsWith("@workspace/")) {
    const file = resolveWorkspaceSpecifier(root, specifier);
    if (!file) return { kind: "unresolved-workspace" };
    return { kind: "file", file };
  }
  if (specifier.startsWith(".")) {
    const file = resolveFile(path.resolve(path.dirname(fromFile), specifier));
    if (!file) return { kind: "unresolved-relative" };
    return { kind: "file", file };
  }
  return { kind: "external" };
}

/**
 * Traverse one pure entrypoint graph and return every React-reaching chain.
 */
export function collectPureLeafGraph(root, entrySpecifier) {
  const entryFile = resolveWorkspaceSpecifier(root, entrySpecifier);
  if (!entryFile) {
    return {
      entry: entrySpecifier,
      files: new Set(),
      violations: [`Cannot resolve pure leaf entrypoint ${entrySpecifier}`],
    };
  }
  const files = new Set();
  const violations = [];
  const queue = [
    {
      file: entryFile,
      chain: [entrySpecifier, path.relative(root, entryFile)],
    },
  ];
  while (queue.length > 0) {
    const { file, chain } = queue.shift();
    if (files.has(file)) continue;
    files.add(file);
    if (TSX_FILE_RE.test(file)) {
      violations.push(
        `${chain.join(" -> ")} (TSX/JSX module requires the React JSX runtime)`,
      );
    }
    if (!SOURCE_FILE_RE.test(file)) continue;
    for (const specifier of runtimeSpecifiers(file)) {
      const resolved = resolveSpecifier(root, file, specifier);
      if (resolved.kind === "banned") {
        violations.push(`${chain.join(" -> ")} -> ${specifier}`);
        continue;
      }
      if (resolved.kind === "unresolved-workspace") {
        violations.push(
          `${chain.join(" -> ")} -> ${specifier} (unmapped workspace export)`,
        );
        continue;
      }
      if (resolved.kind === "unresolved-relative") {
        violations.push(
          `${chain.join(" -> ")} -> ${specifier} (unresolved relative import)`,
        );
        continue;
      }
      if (resolved.kind !== "file") continue;
      queue.push({
        file: resolved.file,
        chain: [...chain, path.relative(root, resolved.file)],
      });
    }
  }
  return { entry: entrySpecifier, files, violations };
}

export function checkPureLeafGraph(root, entries = PURE_LEAF_ENTRIES) {
  const results = entries.map((entry) => collectPureLeafGraph(root, entry));
  const failures = results.filter((result) => result.violations.length > 0);
  return { results, failures };
}

function parseRoot(argv) {
  const index = argv.indexOf("--root");
  if (index !== -1 && argv[index + 1]) {
    return path.resolve(argv[index + 1]);
  }
  return DEFAULT_ROOT;
}

function main() {
  const root = parseRoot(process.argv.slice(2));
  const { results, failures } = checkPureLeafGraph(root);
  if (failures.length > 0) {
    console.error(
      `check-pure-leaf-graph: FAIL (${failures.length}/${results.length} pure leaf entries reach React)`,
    );
    for (const failure of failures) {
      console.error(
        `\n${failure.entry} (${failure.files.size} modules) reaches React:`,
      );
      for (const violation of failure.violations) {
        console.error(`  ${violation}`);
      }
    }
    process.exit(1);
  }
  const moduleCount = new Set(results.flatMap((result) => [...result.files]))
    .size;
  console.log(
    `check-pure-leaf-graph: OK (${results.length} pure entries, ${moduleCount} modules)`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}
