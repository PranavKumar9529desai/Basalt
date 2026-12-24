import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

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

/**
 * Pre-existing external compatibility surface of each `index.ts`. UI views
 * are expected here; runtime descriptors/activation/controllers are not.
 */
const INDEX_ALLOWLIST: Record<Feature, readonly string[]> = {
  vault: [
    "BacklinkEntry",
    "BacklinkMention",
    "BacklinksView",
    "BootResult",
    "CreateNoteResult",
    "DraggedFile",
    "FileSortOrder",
    "FileTree",
    "FlatTreeNode",
    "IndexingProgressToast",
    "IndexingSnapshotSource",
    "LinkTarget",
    "OutgoingLinkEntry",
    "OutgoingLinksView",
    "OutgoingSubpathKind",
    "OutgoingUnlinkedMatch",
    "SORT_OPTIONS",
    "UseVaultControllerReturn",
    "UseVaultMutationsReturn",
    "VaultRegistryEntry",
    "VaultSplash",
    "VaultTreeIndex",
    "WorkspaceSnapshot",
    "copyPathsAs",
    "decodeBinaryTree",
    "findVaultNode",
    "refreshVaultTree",
    "setActiveVaultSortOrder",
    "useIndexingSnapshot",
    "useVaultController",
    "useVaultExplorerStore",
    "useVaultModalStore",
    "useVaultMutations",
    "useVaultNode",
    "useVaultSwitcher",
    "useVaultTree",
    "useVaultTreeStore",
  ],
  bookmarks: [
    "BookmarkGroupItem",
    "BookmarkInput",
    "BookmarkItem",
    "BookmarkService",
    "BookmarkServiceOptions",
    "BookmarksAppLike",
    "DockBookmarks",
    "addBookmark",
    "attachBookmarkService",
    "bookmarkGroupCommandDeclarations",
    "createBookmarkService",
    "createGroup",
    "detachBookmarkService",
    "getAllGroupIds",
    "getBookmarksSnapshot",
    "isPathBookmarked",
    "loadBookmarks",
    "removeBookmark",
    "renameBookmark",
    "resetBookmarks",
    "subscribeBookmarks",
    "toggleBookmarkPath",
    "useBookmarksStore",
  ],
  tags: [
    "TagColorStyles",
    "TagColorStylesProps",
    "TagCountsAppLike",
    "TagCountsLeafLike",
    "TagEntry",
    "TagRecord",
    "TagsView",
    "TagsViewProps",
  ],
  search: [
    "DockSearch",
    "PreviewDeps",
    "SearchAppLike",
    "SearchChangeBatch",
    "SearchEventsLike",
    "SearchOptions",
    "noteToPickerCandidate",
    "searchCommandDeclarations",
    "searchContent",
    "searchFiles",
    "useSearchStore",
  ],
  templates: [
    "DEFAULT_DATE_FORMAT",
    "DEFAULT_MONTHLY_FORMAT",
    "DEFAULT_QUARTERLY_FORMAT",
    "DEFAULT_TIME_FORMAT",
    "DEFAULT_WEEKLY_FORMAT",
    "DEFAULT_YEARLY_FORMAT",
    "PeriodicConfig",
    "PeriodicContext",
    "Periodicity",
    "expandPeriodicTemplate",
    "findNextChronologicalNote",
    "findPrevChronologicalNote",
    "formatDate",
    "getRelativeDayOfWeek",
    "getWeekStart",
    "parsePeriodicFilename",
    "stepDate",
    "templateCommandDeclarations",
    "useTemplatePickerStore",
    "useTemplateRecentsStore",
  ],
  onboarding: [
    "ObsidianImportPrompt",
    "ObsidianImportStatus",
    "requestObsidianImport",
    "useOnboardingStore",
  ],
  tasks: [
    "editTaskRow",
    "setTaskContext",
    "taskCommandDeclarations",
    "toggleTaskRow",
    "useTaskModalStore",
  ],
};

const FORBIDDEN_SPECIFIER = new RegExp(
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
    ].join("|") +
    ")(?:/|$)",
);

const ALLOWED_EDITOR_SUBPATHS = new Set([
  "@workspace/editor/pure",
  "@workspace/editor/types",
]);

function isForbiddenSpecifier(specifier: string): boolean {
  if (specifier === "@workspace/editor" || specifier.startsWith("@workspace/editor/")) {
    return !ALLOWED_EDITOR_SUBPATHS.has(specifier);
  }
  if (specifier.startsWith("@workspace/ui/")) return true;
  return FORBIDDEN_SPECIFIER.test(specifier);
}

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

/**
 * Only static imports/re-exports participate in the boot graph. Deferred
 * `import()` expressions are allowed for lazy UI/editor actions.
 */
function staticSpecifiers(file: string, source: string): string[] {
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
  for (const condition of ["import", "browser", "module", "default", "require"]) {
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
      const matched = subpath.slice(prefix.length, subpath.length - suffix.length);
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
  return resolveRelativeFile(path.resolve(path.dirname(pkgJsonPath), target), loader);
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
  const display = (file: string) => (root ? path.relative(root, file) : file);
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
    for (const specifier of staticSpecifiers(file, source)) {
      if (isForbiddenSpecifier(specifier)) {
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

function exportedNames(
  file: string,
  loader: GraphLoader = diskLoader,
  root: string | null = ROOT,
  seen = new Set<string>(),
): Set<string> {
  const names = new Set<string>();
  if (seen.has(file)) return names;
  seen.add(file);
  const source = loader.read(file);
  if (source === null) return names;
  const sourceFile = parseSource(file, source);
  const expandAll = (specifier: string): void => {
    let resolved: string | null = null;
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

function runtimeBarrelViolations(
  indexFile: string,
  indexSource: string,
  runtimeFile: string,
  runtimeSource: string,
): string[] {
  const runtimeNames = exportedNames(runtimeFile, memoryLoader(new Map([[runtimeFile, runtimeSource]])), null);
  const indexNames = new Set(
    exportedNames(indexFile, memoryLoader(new Map([[indexFile, indexSource]])), null),
  );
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

  it("exposes consistent descriptor metadata and activation surface", () => {
    for (const feature of FEATURES) {
      const entry = featureFile(feature, "runtime.ts");
      const source = readFileSync(entry, "utf8");
      const names = exportedNames(entry, memoryLoader(new Map([[entry, source]])), ROOT);
      expect(names.has(RUNTIME_EXPORTS[feature].descriptor)).toBe(true);
      expect(names.has(RUNTIME_EXPORTS[feature].activate)).toBe(true);
    }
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
              (ts.isStringLiteral(specifier) && /\.(?:css|json)$/.test(specifier.text)),
            `${feature}/runtime.ts has a bare side-effect import`,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps lazy UI entry barrels on the legacy allowlist without runtime leaks", () => {
    for (const feature of FEATURES) {
      const indexFile = featureFile(feature, "index.ts");
      const runtimeFile = featureFile(feature, "runtime.ts");
      expect(existsSync(indexFile), `${feature}/index.ts missing`).toBe(true);
      const indexSource = readFileSync(indexFile, "utf8");
      const runtimeSource = readFileSync(runtimeFile, "utf8");
      const violations = runtimeBarrelViolations(
        indexFile,
        indexSource,
        runtimeFile,
        runtimeSource,
      );
      expect(violations, `${feature} UI barrel`).toEqual([]);
      const names = [...exportedNames(indexFile, diskLoader, ROOT)].sort();
      expect(new Set(names), `${feature} UI barrel allowlist`).toEqual(
        new Set(INDEX_ALLOWLIST[feature]),
      );
    }
  });

  it("rejects transitive React/heavy static imports but allows deferred dynamic import()", () => {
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
        "/fixture/editor.ts",
        'import { EditorView } from "@workspace/editor";\nexport const editor = EditorView;',
      ],
      [
        "/fixture/dynamic.ts",
        'export const loadEditor = () => import("@workspace/editor");\nexport const loadReact = () => import("react");\nexport const loadCM = () => import("@codemirror/view");',
      ],
    ]);
    const fixtureLoader = memoryLoader(fixtureFiles);
    const transitive = collectRuntimeGraph("/fixture/runtime.ts", fixtureLoader, null);
    expect(transitive.violations.join("\n")).toContain("heavy.tsx");
    expect(transitive.violations.join("\n")).toContain("react");

    const heavy = collectRuntimeGraph("/fixture/editor.ts", fixtureLoader, null);
    expect(heavy.violations.join("\n")).toContain("@workspace/editor");

    const dynamic = collectRuntimeGraph("/fixture/dynamic.ts", fixtureLoader, null);
    expect(dynamic.violations).toEqual([]);
  });

  it("rejects barrels that re-export runtime symbols or the runtime entry", () => {
    const runtimeSource = 'export const thing = 1;\nexport function activateThing() { return thing; }';
    const indexSource = 'export { thing } from "./runtime";';
    const violations = runtimeBarrelViolations(
      "/fixture/index.ts",
      indexSource,
      "/fixture/runtime.ts",
      runtimeSource,
    );
    expect(violations.join("\n")).toContain("re-exports runtime symbol thing");
    expect(violations.join("\n")).toContain("references runtime entry");

    const starViolations = runtimeBarrelViolations(
      "/fixture/index.ts",
      'export * from "./runtime";',
      "/fixture/runtime.ts",
      runtimeSource,
    );
    expect(starViolations.join("\n")).toContain("references runtime entry");
  });
});
