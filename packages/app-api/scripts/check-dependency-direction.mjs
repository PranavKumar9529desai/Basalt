#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const BANNED_EXT = /\.(?:tsx|jsx)$/;
const BANNED_PACKAGES =
  /^(?:react(?:-dom)?(?:\/|$)|@ui-sdk\/|@workspace\/(?:ui|editor|views|commands|keybindings)(?:\/|$))/;
const ALLOWED_RUNTIME_WORKSPACE = new Set([
  "@workspace/utils",
  "@workspace/utils/pure",
]);
const NODE_BUILTIN = /^(?:node:)?(?:fs|path|url|os|util|assert|crypto|events|stream|buffer|process|module)$/;
const PATH_SEGMENT_BAN = /(^|[\\/])(?:features|app-shell)([\\/]|$)/;

function packageNameOf(specifier) {
  if (specifier.startsWith("@")) {
    return specifier.split("/").slice(0, 2).join("/");
  }
  return specifier.split("/")[0];
}

function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  return (
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function isTypeOnlyExport(node) {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return (
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

function normalizePath(filePath) {
  return path.resolve(filePath).split(path.sep).join("/");
}

function checkSpecifier({
  specifier,
  typeOnly,
  filePath,
  root,
  isTest,
}) {
  const violations = [];
  const at = normalizePath(filePath);
  const packageRoot = normalizePath(path.join(root, "packages/app-api"));
  const report = (reason) => {
    violations.push({ file: at, specifier, reason });
  };

  if (BANNED_PACKAGES.test(specifier)) {
    report("forbidden package for app-api");
    return violations;
  }
  if (specifier === "@workspace/platform" || specifier.startsWith("@workspace/platform/")) {
    if (!typeOnly) report("@workspace/platform is type-only for app-api");
    return violations;
  }
  if (ALLOWED_RUNTIME_WORKSPACE.has(specifier)) {
    return violations;
  }
  if (specifier.startsWith("@workspace/")) {
    report("workspace package is outside the app-api dependency direction");
    return violations;
  }
  if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
    const resolved = normalizePath(
      path.isAbsolute(specifier)
        ? specifier
        : path.resolve(path.dirname(filePath), specifier),
    );
    if (PATH_SEGMENT_BAN.test(specifier) || PATH_SEGMENT_BAN.test(resolved)) {
      report("forbidden features/app-shell path");
      return violations;
    }
    const relative = path.relative(packageRoot, resolved).split(path.sep).join("/");
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      report("relative import leaves the app-api package");
      return violations;
    }
    return violations;
  }
  if (specifier.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(specifier)) {
    report("absolute path import");
    return violations;
  }
  if (isTest && (specifier === "vitest" || NODE_BUILTIN.test(specifier))) {
    return violations;
  }
  if (specifier.startsWith("node:")) {
    report("node builtin outside app-api tests");
    return violations;
  }
  const pkg = packageNameOf(specifier);
  if (!isTest && NODE_BUILTIN.test(pkg)) {
    report("node builtin outside app-api tests");
    return violations;
  }
  report("external package not allowed in app-api");
  return violations;
}

export function checkSource(filePath, source, root = DEFAULT_ROOT) {
  const absoluteFile = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(root, filePath);
  const isTest = TEST_FILE.test(absoluteFile);
  const violations = [];
  if (BANNED_EXT.test(absoluteFile)) {
    violations.push({
      file: normalizePath(absoluteFile),
      specifier: null,
      reason: "React/JSX file extension is forbidden in app-api",
    });
  }
  const scriptKind = /\.(?:tsx|jsx)$/.test(absoluteFile)
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    absoluteFile,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  const check = (specifierNode, typeOnly) => {
    if (!specifierNode || !ts.isStringLiteralLike(specifierNode)) return;
    violations.push(
      ...checkSpecifier({
        specifier: specifierNode.text,
        typeOnly,
        filePath: absoluteFile,
        root,
        isTest,
      }),
    );
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      check(node.moduleSpecifier, isTypeOnlyImport(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      check(node.moduleSpecifier, isTypeOnlyExport(node));
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      check(node.moduleReference.expression, false);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
      node.arguments.length >= 1
    ) {
      check(node.arguments[0], false);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
}

function collectSourceFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, out);
    } else if (SOURCE_EXT.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

export function checkAppApiDependencies(root = DEFAULT_ROOT) {
  const srcDir = path.join(root, "packages/app-api/src");
  const files = collectSourceFiles(srcDir).sort();
  const violations = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    violations.push(...checkSource(file, source, root));
  }
  return violations;
}

function selfTest() {
  const root = "/virtual/repo";
  const file = path.join(root, "packages/app-api/src/fixture.ts");
  const bad = [
    'import React from "react";',
    'import { Button } from "@workspace/ui";',
    'import type { X } from "@workspace/editor";',
    'import { x } from "@workspace/views";',
    'import { x } from "@workspace/commands";',
    'import { x } from "@workspace/keybindings";',
    'import { listen } from "@workspace/platform";',
    'import { x } from "../../../../apps/desktop/src/renderer/features/x";',
    'import { x } from "../../../../apps/desktop/src/renderer/app-shell/x";',
    'const mod = import("@workspace/views");',
  ];
  for (const source of bad) {
    if (checkSource(file, source, root).length === 0) {
      throw new Error(`dependency-direction self-test accepted: ${source}`);
    }
  }
  if (checkSource(file, 'import type { DirectTransport } from "@workspace/platform";', root).length > 0) {
    throw new Error("dependency-direction self-test rejected type-only platform");
  }
  if (checkSource(file, 'import { DisposableStore } from "@workspace/utils/pure";', root).length > 0) {
    throw new Error("dependency-direction self-test rejected pure utils");
  }
  if (checkSource(`${file}x`, "export const x = 1;", root).length === 0) {
    throw new Error("dependency-direction self-test accepted a TSX fixture");
  }
  const testFile = path.join(root, "packages/app-api/src/fixture.test.ts");
  if (checkSource(testFile, 'import { describe } from "vitest";', root).length > 0) {
    throw new Error("dependency-direction self-test rejected vitest in a test");
  }
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
  }
  selfTest();
  const violations = checkAppApiDependencies(root);
  if (violations.length > 0) {
    console.error("check-dependency-direction: FAILED");
    for (const violation of violations) {
      console.error(
        `  ${path.relative(root, violation.file)}${violation.specifier ? ` -> ${violation.specifier}` : ""}: ${violation.reason}`,
      );
    }
    return 1;
  }
  console.log("check-dependency-direction: app-api dependency graph is clean");
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
