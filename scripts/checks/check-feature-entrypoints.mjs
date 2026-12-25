#!/usr/bin/env node
/**
 * Two-entrypoint feature contract check (ADR-0150, spec #599).
 *
 * Each feature exposes a boot-safe pure `runtime.ts` entry and a lazy UI
 * `index.ts` entry. This check enforces the mechanical side of that contract:
 *
 *   1. Runtime entry graphs stay free of React, DOM UI, heavy vendors, CSS,
 *      and TSX/JSX modules, and runtime entries have no import-time side
 *      effect statements.
 *   2. Lazy UI barrels never reference or re-export `./runtime`, and their
 *      exported names never overlap the runtime entry's exported names.
 *   3. Cross-feature imports from outside a feature target only its public
 *      entries (`index.ts`, `runtime.ts`, and type-only `types.ts`). Deep
 *      feature imports and their `no-deep-feature-imports` suppressions fail.
 *   4. `apps/desktop/vite/manualChunks.ts` carries only explicit vendor/boot
 *      groups — no feature chunk exclusions or negative-lookahead feature
 *      regexes.
 *
 * Pure predicates accept source strings/loaders so unit tests can feed
 * fixtures without touching repo files.
 *
 *   node scripts/checks/check-feature-entrypoints.mjs [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

export const FEATURES_RELATIVE = "apps/desktop/src/renderer/features";
export const RENDERER_RELATIVE = "apps/desktop/src/renderer";
export const MANUAL_CHUNKS_RELATIVE = "apps/desktop/vite/manualChunks.ts";

const FORBIDDEN_RUNTIME_SPECIFIER = new RegExp(
  "^(?:" +
    [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@ui-sdk/react",
      "@ui-sdk/core",
      "@base-ui",
      "@radix-ui",
      "react-day-picker",
      "zustand",
      "@workspace/ui/components",
      "@workspace/views/react",
      "@workspace/utils/react",
      "@workspace/commands/react",
      "@workspace/keybindings/react",
      "@codemirror",
      "@lezer",
      "@xyflow",
      "@excalidraw",
      "mermaid",
      "@fullcalendar",
      "katex",
      "shiki",
      "cytoscape",
      "three",
    ].join("|") +
    ")(?:/|$)",
);

const ALLOWED_EDITOR_SUBPATHS = new Set([
  "@workspace/editor/pure",
  "@workspace/editor/types",
]);

/** Explicit vendor/boot chunk groups allowed by the production build. */
export const ALLOWED_CHUNK_GROUPS = new Set([
  "vite-preload",
  "early-ipc",
  "app-shared",
  "zustand-vendor",
  "editor-controller",
  "react-vendor",
  "codemirror-vendor",
  "icons",
  "xyflow-vendor",
  "mermaid-vendor",
  "excalidraw-vendor",
  "ui-sdk-core",
  "ui-core",
  "ui-list",
  "ui-popup",
  "tanstack-vendor",
]);

/** Legacy feature chunk group names that must not return. */
export const FORBIDDEN_FEATURE_CHUNK_GROUPS = new Set([
  "Tags",
  "OutgoingLinks",
  "Backlinks",
  "SearchView",
  "BookmarksView",
  "editorBench",
  "index",
]);

const SUPPRESSION_PATTERN =
  /(?:oxlint|eslint)-disable(?:-next-line|-line)?[^\n]*basalt\/no-deep-feature-imports/;

/** @param {string} source @returns {string} */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (line) => " ".repeat(line.length));
}

/** @param {string} file @returns {ts.ScriptKind} */
function scriptKindFor(file) {
  return /\.(?:tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

/** @param {string} file @param {string} source @returns {ts.SourceFile} */
export function parseSource(file, source) {
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(file),
  );
}

/** @param {ts.ImportDeclaration} node @returns {boolean} */
function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  return (
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

/** @param {ts.ExportDeclaration} node @returns {boolean} */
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

/**
 * Only static imports/re-exports participate in the boot graph. Deferred
 * `import()` expressions are allowed for lazy UI/editor actions.
 * @param {string} file @param {string} source
 * @returns {string[]}
 */
export function staticSpecifiers(file, source) {
  const sourceFile = parseSource(file, source);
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
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...specifiers];
}

/** @param {string} specifier @returns {boolean} */
function isForbiddenRuntimeSpecifier(specifier) {
  if (/\.(?:css|scss|sass|less)$/.test(specifier)) return true;
  if (
    specifier === "@workspace/editor" ||
    specifier.startsWith("@workspace/editor/")
  ) {
    return !ALLOWED_EDITOR_SUBPATHS.has(specifier);
  }
  if (specifier.startsWith("@workspace/ui/")) return true;
  return FORBIDDEN_RUNTIME_SPECIFIER.test(specifier);
}

/**
 * @typedef {{ exists(file: string): boolean, read(file: string): string | null }} GraphLoader
 */

/** @returns {GraphLoader} */
export function diskLoader() {
  return {
    exists(file) {
      return existsSync(file) && statSync(file).isFile();
    },
    read(file) {
      return existsSync(file) && statSync(file).isFile()
        ? readFileSync(file, "utf8")
        : null;
    },
  };
}

/** @param {ReadonlyMap<string, string>} files @returns {GraphLoader} */
export function memoryLoader(files) {
  const resolved = new Map(
    [...files].map(([file, source]) => [path.resolve(file), source]),
  );
  return {
    exists(file) {
      return resolved.has(path.resolve(file));
    },
    read(file) {
      return resolved.get(path.resolve(file)) ?? null;
    },
  };
}

/** @param {string} base @param {GraphLoader} loader @returns {string | null} */
function resolveRelativeFile(base, loader) {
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
  return candidates.find((candidate) => loader.exists(candidate)) ?? null;
}

/** @param {unknown} value @returns {string | undefined} */
function pickExportTarget(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  for (const condition of ["import", "browser", "module", "default", "require"]) {
    if (condition in value) {
      const target = pickExportTarget(value[condition]);
      if (target) return target;
    }
  }
  return undefined;
}

/** @param {unknown} exportsField @param {string} subpath @returns {string | undefined} */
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
      const matched = subpath.slice(prefix.length, subpath.length - suffix.length);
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

/** @param {string} root @param {string} specifier @param {GraphLoader} loader */
function resolveWorkspaceFile(root, specifier, loader) {
  const parts = specifier.split("/");
  const packageName = parts[1];
  if (!packageName) return null;
  const pkgJsonPath = path.join(root, "packages", packageName, "package.json");
  const pkgSource = loader.read(pkgJsonPath);
  if (pkgSource === null) return null;
  const pkg = JSON.parse(pkgSource);
  const subpath = parts.length > 2 ? `./${parts.slice(2).join("/")}` : ".";
  let target = lookupExport(pkg.exports, subpath);
  if (!target && subpath === ".") target = pkg.main;
  if (!target) return null;
  return resolveRelativeFile(path.resolve(path.dirname(pkgJsonPath), target), loader);
}

/**
 * Traverse the static import graph of one runtime entry.
 * @param {string} entryFile @param {GraphLoader} loader @param {string | null} root
 * @returns {{ files: string[], violations: string[] }}
 */
export function checkRuntimeGraph(entryFile, loader = diskLoader(), root = DEFAULT_ROOT) {
  const files = new Set();
  const violations = [];
  const display = (file) => (root ? path.relative(root, file) : file);
  const queue = [{ file: entryFile, chain: [display(entryFile)] }];
  while (queue.length > 0) {
    const { file, chain } = queue.shift();
    if (files.has(file)) continue;
    files.add(file);
    if (/\.(?:tsx|jsx)$/.test(file)) {
      violations.push(
        [...chain, "(TSX/JSX module pulls the React JSX runtime)"].join(" -> "),
      );
    }
    if (!/\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/.test(file)) continue;
    const source = loader.read(file);
    if (source === null) continue;
    for (const specifier of staticSpecifiers(file, source)) {
      if (isForbiddenRuntimeSpecifier(specifier)) {
        violations.push([...chain, specifier].join(" -> "));
        continue;
      }
      let resolved = null;
      if (specifier.startsWith(".")) {
        resolved = resolveRelativeFile(
          path.resolve(path.dirname(file), specifier),
          loader,
        );
        if (!resolved) {
          violations.push(
            `${[...chain, specifier].join(" -> ")} (unresolved relative import)`,
          );
          continue;
        }
      } else if (root && specifier.startsWith("@workspace/")) {
        resolved = resolveWorkspaceFile(root, specifier, loader);
        if (!resolved) {
          violations.push(
            `${[...chain, specifier].join(" -> ")} (unmapped workspace export)`,
          );
          continue;
        }
      }
      if (!resolved) continue;
      queue.push({ file: resolved, chain: [...chain, display(resolved)] });
    }
  }
  return { files: [...files], violations };
}

/**
 * Runtime entries must not execute statements at import time or carry bare
 * side-effect imports beyond the explicitly tolerated data/asset extensions.
 * @param {string} file @param {string} source @returns {string[]}
 */
export function checkRuntimeEntryStatements(file, source) {
  const problems = [];
  const sourceFile = parseSource(file, source);
  for (const statement of sourceFile.statements) {
    if (ts.isExpressionStatement(statement)) {
      problems.push(`${file}: runtime entry has an import-time expression statement`);
    }
    if (ts.isImportDeclaration(statement)) {
      const specifier = statement.moduleSpecifier;
      const tolerated =
        statement.importClause !== undefined ||
        (ts.isStringLiteral(specifier) && /\.(?:css|json)$/.test(specifier.text));
      if (!tolerated) {
        problems.push(`${file}: runtime entry has a bare side-effect import`);
      }
    }
  }
  return problems;
}

/** @param {string} file @param {GraphLoader} loader @param {string | null} root @param {Set<string>} seen */
function exportedNames(file, loader, root, seen = new Set()) {
  const names = new Set();
  if (seen.has(file)) return names;
  seen.add(file);
  const source = loader.read(file);
  if (source === null) return names;
  const sourceFile = parseSource(file, source);
  const expandAll = (specifier) => {
    let resolved = null;
    if (specifier.startsWith(".")) {
      resolved = resolveRelativeFile(
        path.resolve(path.dirname(file), specifier),
        loader,
      );
    } else if (root && specifier.startsWith("@workspace/")) {
      resolved = resolveWorkspaceFile(root, specifier, loader);
    }
    if (resolved) {
      for (const name of exportedNames(resolved, loader, root, seen)) {
        names.add(name);
      }
    }
  };
  for (const statement of sourceFile.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (!statement.exportClause) {
        if (statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
          expandAll(statement.moduleSpecifier.text);
        }
        continue;
      }
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          names.add(element.name.text);
        }
      } else {
        names.add(statement.exportClause.name.text);
      }
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      names.add("default");
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement)
      ? ts.getModifiers(statement)
      : undefined;
    if (!modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
      }
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      names.add(statement.name.text);
    }
  }
  return names;
}

/**
 * Lazy UI barrel must not reference the runtime entry and must not re-export
 * any runtime symbol name.
 * @param {string} indexFile @param {string} indexSource
 * @param {string} runtimeFile @param {string} runtimeSource
 * @param {string | null} root
 * @returns {string[]}
 */
export function checkBarrelContract(
  indexFile,
  indexSource,
  runtimeFile,
  runtimeSource,
  root = null,
) {
  const problems = [];
  const memory = memoryLoader(
    new Map([
      [indexFile, indexSource],
      [runtimeFile, runtimeSource],
    ]),
  );
  const runtimeNames = exportedNames(runtimeFile, memory, root);
  const indexNames = exportedNames(indexFile, memory, root);
  for (const name of runtimeNames) {
    if (indexNames.has(name)) {
      problems.push(`${indexFile}: UI barrel re-exports runtime symbol ${name}`);
    }
  }
  const sourceFile = parseSource(indexFile, indexSource);
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      /^\.\/runtime(?:\.ts)?$/.test(node.moduleSpecifier.text)
    ) {
      problems.push(
        `${indexFile}: UI barrel references runtime entry via "${node.moduleSpecifier.text}"`,
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

/** Alias preserving the runtime-graph harness vocabulary. */
export function runtimeBarrelViolations(
  indexFile,
  indexSource,
  runtimeFile,
  runtimeSource,
) {
  return checkBarrelContract(indexFile, indexSource, runtimeFile, runtimeSource);
}

/**
 * Suppression comments that silence the deep-feature-import rule.
 * @param {string} file @param {string} source @returns {string[]}
 */
export function checkDeepImportSuppressions(file, source) {
  const problems = [];
  source.split("\n").forEach((line, index) => {
    if (!SUPPRESSION_PATTERN.test(line)) return;
    problems.push(
      `${file}:${index + 1}: no-deep-feature-imports suppression remains; import through the feature's public entry instead`,
    );
  });
  return problems;
}

/** @param {string} file @param {string} source @returns {string} */
function toPosix(file) {
  return file.split(path.sep).join("/");
}

/** @param {string} specifier @param {string} file @returns {string} */
function resolveRelative(specifier, file) {
  return path.resolve(path.dirname(file), specifier);
}

/**
 * Check one source file for feature-boundary import violations.
 * @param {string} file absolute path
 * @param {string} source
 * @param {string} root
 * @returns {string[]}
 */
export function checkFeatureImportsInSource(file, source, root = DEFAULT_ROOT) {
  const problems = [];
  const renderer = path.resolve(root, RENDERER_RELATIVE);
  const featuresRoot = path.resolve(root, FEATURES_RELATIVE);
  const rel = toPosix(path.relative(renderer, file));
  if (rel.startsWith("..")) return problems;
  const segments = rel.split("/");
  const featureIndex = segments.indexOf("features");
  const importerFeature =
    featureIndex !== -1 ? segments[featureIndex + 1] ?? null : null;
  const importerInsideFeature =
    importerFeature !== null && featureIndex + 2 < segments.length;

  const sourceFile = parseSource(file, source);
  const checkTarget = (node, specifier, typeOnly) => {
    if (typeof specifier !== "string" || !specifier.startsWith(".")) return;
    const target = resolveRelative(specifier, file);
    const targetRel = toPosix(path.relative(featuresRoot, target));
    if (targetRel.startsWith("..")) return;
    const parts = targetRel.split("/");
    const targetFeature = parts[0];
    const rest = parts.slice(1).join("/");
    const targetIsTypes = /^types(?:\.ts)?$/.test(rest);
    const targetIsRuntime = /^runtime(?:\.ts)?$/.test(rest);
    const targetIsBarrel = rest === "" || /^index(?:\.ts)?$/.test(rest);
    if (importerFeature === targetFeature) {
      // Same-feature imports are internal and allowed.
      return;
    }
    if (importerInsideFeature) {
      if (targetIsTypes && typeOnly) return;
      problems.push(
        `${file}: features/${importerFeature} imports another feature's internals (${specifier}); only type-only features/${targetFeature}/types.ts is allowed`,
      );
      return;
    }
    if (targetIsBarrel || targetIsRuntime) return;
    if (targetIsTypes && typeOnly) return;
    problems.push(
      `${file}: deep feature import "${specifier}" targets features/${targetFeature}/${rest}; import the feature's public entry (index.ts, runtime.ts, or type-only types.ts) instead`,
    );
  };

  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkTarget(
        node,
        node.moduleSpecifier.text,
        isTypeOnlyImport(node),
      );
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkTarget(
        node,
        node.moduleSpecifier.text,
        isTypeOnlyExport(node),
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return problems;
}

/**
 * Manual chunk rules must carry only explicit vendor/boot groups.
 * @param {string} source @param {string} label
 * @returns {string[]}
 */
export function checkManualChunksSource(source, label = MANUAL_CHUNKS_RELATIVE) {
  const problems = [];
  const code = stripComments(source);
  if (/features[\\/]/.test(code)) {
    problems.push(
      `${label}: feature chunk exclusion/regex remains; keep only explicit vendor groups`,
    );
  }
  for (const match of code.matchAll(/\bname\s*:\s*["']([^"']+)["']/g)) {
    const name = match[1];
    if (
      FORBIDDEN_FEATURE_CHUNK_GROUPS.has(name) ||
      !ALLOWED_CHUNK_GROUPS.has(name)
    ) {
      problems.push(
        `${label}: non-vendor chunk group "${name}" remains; keep only explicit vendor groups`,
      );
    }
  }
  return problems;
}

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry === "dist" || entry === ".git") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else if (/\.(?:ts|tsx|mts|cts|js|jsx|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

/** @param {string} root @returns {string[]} */
export function checkFeatureEntrypoints(root) {
  const problems = [];
  const renderer = path.resolve(root, RENDERER_RELATIVE);
  const featuresRoot = path.resolve(root, FEATURES_RELATIVE);
  const loader = diskLoader();

  let featureNames = [];
  try {
    featureNames = readdirSync(featuresRoot).filter((entry) => {
      const dir = path.join(featuresRoot, entry);
      return (
        statSync(dir).isDirectory() &&
        (existsSync(path.join(dir, "index.ts")) ||
          existsSync(path.join(dir, "runtime.ts")))
      );
    });
  } catch {
    featureNames = [];
  }

  for (const feature of featureNames) {
    const dir = path.join(featuresRoot, feature);
    const runtimeFile = path.join(dir, "runtime.ts");
    const indexFile = path.join(dir, "index.ts");
    if (existsSync(runtimeFile)) {
      const runtimeSource = readFileSync(runtimeFile, "utf8");
      problems.push(...checkRuntimeEntryStatements(runtimeFile, runtimeSource));
      const graph = checkRuntimeGraph(runtimeFile, loader, root);
      for (const violation of graph.violations) {
        problems.push(`${runtimeFile}: runtime graph violation: ${violation}`);
      }
    }
    if (existsSync(indexFile)) {
      const indexSource = readFileSync(indexFile, "utf8");
      if (existsSync(runtimeFile)) {
        problems.push(
          ...checkBarrelContract(
            indexFile,
            indexSource,
            runtimeFile,
            readFileSync(runtimeFile, "utf8"),
            root,
          ),
        );
      } else if (/(?:import|export)[^\n]*["']\.\/runtime(?:\.ts)?["']/.test(indexSource)) {
        problems.push(`${indexFile}: UI barrel references missing runtime entry`);
      }
    }
  }

  for (const file of walkFiles(renderer)) {
    const source = readFileSync(file, "utf8");
    const rel = toPosix(path.relative(renderer, file));
    const segments = rel.split("/");
    const featureIndex = segments.indexOf("features");
    const insideFeatureInternal =
      featureIndex !== -1 && featureIndex + 2 < segments.length;
    if (!insideFeatureInternal || /\/features\/[^/]+\/(?:index|runtime)\.ts$/.test(rel)) {
      problems.push(...checkDeepImportSuppressions(file, source));
    }
    problems.push(...checkFeatureImportsInSource(file, source, root));
  }

  const manualChunksFile = path.resolve(root, MANUAL_CHUNKS_RELATIVE);
  if (existsSync(manualChunksFile)) {
    problems.push(
      ...checkManualChunksSource(
        readFileSync(manualChunksFile, "utf8"),
        MANUAL_CHUNKS_RELATIVE,
      ),
    );
  }

  return problems;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-feature-entrypoints: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }

  const problems = checkFeatureEntrypoints(root);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`check-feature-entrypoints: ${problem}`);
    }
    return 1;
  }
  console.log(
    "check-feature-entrypoints: OK (runtime graphs pure, lazy barrels isolated, no deep feature imports or suppressions, vendor-only chunk groups)",
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
