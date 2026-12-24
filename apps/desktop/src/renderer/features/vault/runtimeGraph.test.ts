import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { activateVaultRuntime, vaultRuntimeDescriptor } from "./runtime";

function findRepoRoot(start: string): string {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(path.join(dir, "packages/icons/package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate repo root from ${start}`);
}

const ROOT = findRepoRoot(process.cwd());

const FEATURES = [
  "vault",
  "bookmarks",
  "tags",
  "search",
  "templates",
  "onboarding",
  "tasks",
] as const;

type Feature = (typeof FEATURES)[number];

const RUNTIME_EXPORTS: Record<
  Feature,
  { readonly descriptor: string; readonly activate: string }
> = {
  vault: {
    descriptor: "vaultRuntimeDescriptor",
    activate: "activateVaultRuntime",
  },
  bookmarks: {
    descriptor: "bookmarksRuntimeDescriptor",
    activate: "activateBookmarksRuntime",
  },
  tags: {
    descriptor: "tagsRuntimeDescriptor",
    activate: "activateTagsRuntime",
  },
  search: {
    descriptor: "searchRuntimeDescriptor",
    activate: "activateSearchRuntime",
  },
  templates: {
    descriptor: "templatesRuntimeDescriptor",
    activate: "activateTemplatesRuntime",
  },
  onboarding: {
    descriptor: "onboardingRuntimeDescriptor",
    activate: "activateOnboardingRuntime",
  },
  tasks: {
    descriptor: "tasksRuntimeDescriptor",
    activate: "activateTasksRuntime",
  },
};

const FORBIDDEN_SPECIFIER = new RegExp(
  "^(?:" +
    [
      "react",
      "react-dom",
      "@ui-sdk/react",
      "@ui-sdk/core",
      "@base-ui",
      "@radix-ui",
      "react-day-picker",
      "zustand",
      "@workspace/editor",
      "@workspace/views/react",
      "@workspace/ui/components",
      "@codemirror",
      "@lezer",
      "@xyflow",
      "@excalidraw",
      "mermaid",
      "@fullcalendar",
      "katex",
      "shiki",
      "cytoscape",
    ].join("|") +
    ")(?:/|$)",
);

interface GraphLoader {
  exists(file: string): boolean;
  read(file: string): string | null;
}

const diskLoader: GraphLoader = {
  exists(file) {
    return existsSync(file) && statSync(file).isFile();
  },
  read(file) {
    return existsSync(file) && statSync(file).isFile()
      ? readFileSync(file, "utf8")
      : null;
  },
};

function memoryLoader(files: ReadonlyMap<string, string>): GraphLoader {
  return {
    exists(file) {
      return files.has(path.resolve(file));
    },
    read(file) {
      return files.get(path.resolve(file)) ?? null;
    },
  };
}

function parseSource(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.(?:tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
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

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

function runtimeSpecifiers(file: string, source: string): string[] {
  const sourceFile = parseSource(file, source);
  const specifiers = new Set<string>();
  const visit = (node: ts.Node): void => {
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
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const first = node.arguments[0];
      if (first && ts.isStringLiteralLike(first)) specifiers.add(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...specifiers];
}

function resolveRelativeFile(
  base: string,
  loader: GraphLoader,
): string | null {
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

function pickExportTarget(value: unknown): string | undefined {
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
      const target = pickExportTarget(
        (value as Record<string, unknown>)[condition],
      );
      if (target) return target;
    }
  }
  return undefined;
}

function lookupExport(exportsField: unknown, subpath: string): string | undefined {
  if (typeof exportsField === "string") {
    return subpath === "." ? exportsField : undefined;
  }
  if (!exportsField || typeof exportsField !== "object") return undefined;
  const map = exportsField as Record<string, unknown>;
  if (subpath in map) return pickExportTarget(map[subpath]);
  for (const [pattern, value] of Object.entries(map)) {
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
  const hasSubpathKeys = Object.keys(map).some((key) => key.startsWith("."));
  if (subpath === "." && !hasSubpathKeys) return pickExportTarget(map);
  return undefined;
}

function resolveWorkspaceFile(
  root: string,
  specifier: string,
  loader: GraphLoader,
): string | null {
  const parts = specifier.split("/");
  const packageName = parts[1];
  if (!packageName) return null;
  const pkgJsonPath = path.join(root, "packages", packageName, "package.json");
  const pkgSource = loader.read(pkgJsonPath);
  if (pkgSource === null) return null;
  const pkg = JSON.parse(pkgSource) as {
    main?: string;
    exports?: Record<string, unknown>;
  };
  const subpath = parts.length > 2 ? `./${parts.slice(2).join("/")}` : ".";
  let target = lookupExport(pkg.exports, subpath);
  if (!target && subpath === ".") target = pkg.main;
  if (!target) return null;
  return resolveRelativeFile(
    path.resolve(path.dirname(pkgJsonPath), target),
    loader,
  );
}

interface GraphResult {
  files: string[];
  violations: string[];
}

function collectRuntimeGraph(
  entryFile: string,
  loader: GraphLoader,
  root: string | null,
): GraphResult {
  const files = new Set<string>();
  const violations: string[] = [];
  const display = (file: string) =>
    root ? path.relative(root, file) : file;
  const queue: Array<{ file: string; chain: string[] }> = [
    { file: entryFile, chain: [display(entryFile)] },
  ];
  while (queue.length > 0) {
    const { file, chain } = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    if (/\.(?:tsx|jsx)$/.test(file)) {
      violations.push(
        `${[...chain, "(TSX/JSX module pulls the React JSX runtime)"].join(" -> ")}`,
      );
    }
    if (!/\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/.test(file)) continue;
    const source = loader.read(file);
    if (source === null) continue;
    for (const specifier of runtimeSpecifiers(file, source)) {
      if (FORBIDDEN_SPECIFIER.test(specifier)) {
        violations.push([...chain, specifier].join(" -> "));
        continue;
      }
      let resolved: string | null = null;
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

function exportedNames(file: string, source: string): Set<string> {
  const sourceFile = parseSource(file, source);
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (!statement.exportClause) {
        names.add("*");
      } else if (ts.isNamedExports(statement.exportClause)) {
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
    if (
      !modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    ) {
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          names.add(declaration.name.text);
        }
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

function runtimeBarrelViolations(
  indexFile: string,
  indexSource: string,
  runtimeFile: string,
  runtimeSource: string,
): string[] {
  const runtimeNames = exportedNames(runtimeFile, runtimeSource);
  const indexNames = exportedNames(indexFile, indexSource);
  const violations: string[] = [];
  for (const name of runtimeNames) {
    if (indexNames.has(name)) {
      violations.push(`UI barrel re-exports runtime symbol ${name}`);
    }
  }
  const sourceFile = parseSource(indexFile, indexSource);
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      /^\.\/runtime(?:\.ts)?$/.test(node.moduleSpecifier.text)
    ) {
      violations.push(
        `UI barrel references runtime entry via "${node.moduleSpecifier.text}"`,
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
}

function featureFile(feature: Feature, name: string): string {
  return path.resolve(
    ROOT,
    "apps/desktop/src/renderer/features",
    feature,
    name,
  );
}

describe("batch 1 feature runtime entry graph", () => {
  it("keeps every runtime entry graph free of React and heavy UI imports", () => {
    for (const feature of FEATURES) {
      const entry = featureFile(feature, "runtime.ts");
      expect(existsSync(entry), `${feature}/runtime.ts missing`).toBe(true);
      const result = collectRuntimeGraph(entry, diskLoader, ROOT);
      expect(result.files.length, `${feature} graph empty`).toBeGreaterThan(0);
      expect(result.violations, `${feature} runtime graph`).toEqual([]);
    }
  });

  it("exposes a consistent descriptor and activation surface", () => {
    for (const feature of FEATURES) {
      const entry = featureFile(feature, "runtime.ts");
      const source = readFileSync(entry, "utf8");
      const names = exportedNames(entry, source);
      expect(names.has(RUNTIME_EXPORTS[feature].descriptor)).toBe(true);
      expect(names.has(RUNTIME_EXPORTS[feature].activate)).toBe(true);
    }
    const activation = vaultRuntimeDescriptor.activate();
    expect(activation.id).toBe("vault");
    expect(() => activation.dispose()).not.toThrow();
    expect(activateVaultRuntime().id).toBe("vault");
  });

  it("has no import-time side-effect statements in runtime entries", () => {
    for (const feature of FEATURES) {
      const entry = featureFile(feature, "runtime.ts");
      const sourceFile = parseSource(entry, readFileSync(entry, "utf8"));
      for (const statement of sourceFile.statements) {
        expect(ts.isExpressionStatement(statement)).toBe(false);
        if (ts.isImportDeclaration(statement)) {
          const specifier = statement.moduleSpecifier;
          expect(
            statement.importClause !== undefined ||
              (ts.isStringLiteral(specifier) &&
                /\.(?:css|json)$/.test(specifier.text)),
            `${feature}/runtime.ts has a bare side-effect import`,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps lazy UI entry barrels free of runtime re-exports", () => {
    for (const feature of FEATURES) {
      const indexFile = featureFile(feature, "index.ts");
      const runtimeFile = featureFile(feature, "runtime.ts");
      expect(existsSync(indexFile), `${feature}/index.ts missing`).toBe(true);
      const violations = runtimeBarrelViolations(
        indexFile,
        readFileSync(indexFile, "utf8"),
        runtimeFile,
        readFileSync(runtimeFile, "utf8"),
      );
      expect(violations, `${feature} UI barrel`).toEqual([]);
    }
  });

  it("rejects React/heavy imports in fixture graphs and barrels", () => {
    const fixtureFiles = new Map<string, string>([
      [
        "/fixture/runtime.ts",
        'import { helper } from "./helper";\nexport const value = helper;',
      ],
      [
        "/fixture/helper.ts",
        'export { helper } from "./heavy";',
      ],
      [
        "/fixture/heavy.tsx",
        'import { useState } from "react";\nexport const helper = useState;',
      ],
      [
        "/fixture/codemirror.ts",
        'export const load = () => import("@codemirror/view");',
      ],
      [
        "/fixture/index.ts",
        'export { value } from "./runtime";',
      ],
    ]);
    const fixtureLoader = memoryLoader(fixtureFiles);
    const transitive = collectRuntimeGraph(
      "/fixture/runtime.ts",
      fixtureLoader,
      null,
    );
    expect(transitive.violations.join("\n")).toContain("heavy.tsx");
    expect(transitive.violations.join("\n")).toContain("react");

    const heavyLoader = memoryLoader(
      new Map([
        [
          "/heavy/runtime.ts",
          'export const load = () => import("@workspace/editor");',
        ],
      ]),
    );
    const heavy = collectRuntimeGraph("/heavy/runtime.ts", heavyLoader, null);
    expect(heavy.violations.join("\n")).toContain("@workspace/editor");

    const barrelViolations = runtimeBarrelViolations(
      "/fixture/index.ts",
      fixtureFiles.get("/fixture/index.ts")!,
      "/fixture/runtime.ts",
      fixtureFiles.get("/fixture/runtime.ts")!,
    );
    expect(barrelViolations.length).toBeGreaterThan(0);
  });
});
