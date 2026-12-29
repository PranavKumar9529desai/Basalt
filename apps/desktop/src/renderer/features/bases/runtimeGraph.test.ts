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
const FEATURES_ROOT = path.resolve(ROOT, "apps/desktop/src/renderer/features");

interface FeatureScope {
  readonly dir: string;
  readonly descriptor: string;
  readonly activate: string;
  readonly indexAllowlist: string[];
}

const FEATURES: FeatureScope[] = [
  {
    dir: "assets",
    descriptor: "assetsRuntimeDescriptor",
    activate: "activateAssetsRuntime",
    indexAllowlist: [
      "AssetFilter",
      "AssetInfo",
      "assetToPickerCandidate",
      "fetchAssets",
      "filterAssets",
    ],
  },
  {
    dir: "bases",
    descriptor: "basesRuntimeDescriptor",
    activate: "activateBasesRuntime",
    indexAllowlist: [
      "BasesHostPort",
      "NativeBasesViewHandle",
      "NativeBasesViewOptions",
      "basesCommandDeclarations",
      "basesHost",
      "basesServices",
      "configureBasesHost",
      "createBasesView",
      "mountBasesView",
      "requireBasesEndpoints",
    ],
  },
  {
    dir: "calendar",
    descriptor: "calendarRuntimeDescriptor",
    activate: "activateCalendarRuntime",
    indexAllowlist: [
      "CreateEventCalendarViewOptions",
      "DailyCalendarViewOptions",
      "DayActivity",
      "WeekStartsOn",
      "createDailyCalendarBasaltView",
      "createEventCalendarView",
      "parseCalendarPreview",
      "resolveWeekStart",
    ],
  },
  {
    dir: "canvas",
    descriptor: "canvasRuntimeDescriptor",
    activate: "activateCanvasRuntime",
    indexAllowlist: [
      "canvasCommandDeclarations",
      "canvasFileDropAt",
      "classifyFileType",
      "createNativeCanvasView",
      "getActiveCanvas",
    ],
  },
  {
    dir: "drawing",
    descriptor: "drawingRuntimeDescriptor",
    activate: "activateDrawingRuntime",
    indexAllowlist: [
      "DRAWING_WIKI_LINK_RE",
      "DrawingView",
      "drawingFileDrop",
      "getDrawingSvgPreview",
    ],
  },
  {
    dir: "folder-view",
    descriptor: "folderViewRuntimeDescriptor",
    activate: "activateFolderViewRuntime",
    indexAllowlist: [
      "FolderViewHandle",
      "FolderViewTabLike",
      "MountFolderViewOptions",
      "createFolderBasaltView",
      "mountFolderView",
    ],
  },
  {
    dir: "graph",
    descriptor: "graphRuntimeDescriptor",
    activate: "activateGraphRuntime",
    indexAllowlist: [
      "DEFAULT_GRAPH_CONTROLS",
      "GraphBenchHandle",
      "GraphControlsData",
      "GraphLeafStateController",
      "GraphLeafViewState",
      "GraphLinkTarget",
      "GraphViewOptions",
      "createGraphLeafState",
      "createGraphView",
      "graphBenchHandle",
      "mountGraphControls",
      "sanitizeGraphControls",
    ],
  },
  {
    dir: "kanban",
    descriptor: "kanbanRuntimeDescriptor",
    activate: "activateKanbanRuntime",
    indexAllowlist: ["createKanbanView", "mountKanbanPreview", "parseKanbanPreview"],
  },
  {
    dir: "plugins",
    descriptor: "pluginsRuntimeDescriptor",
    activate: "activatePluginsRuntime",
    indexAllowlist: [
      "PluginCommandRegistration",
      "PluginEditorExtensionRegistration",
      "PluginEventMessage",
      "PluginHostClientLike",
      "PluginLeafRegistration",
      "PluginModalPayload",
      "PluginNoticePayload",
      "PluginOpenLeafPayload",
      "PluginPromptPayload",
      "PluginRibbonRegistration",
      "PluginStatusBarRegistration",
      "PluginViewRegistration",
      "bindPluginHostClient",
      "createPluginEventBus",
      "getPluginHostClient",
      "getPluginRegistrySnapshot",
      "installPluginEventBus",
      "mountPluginModalDialog",
      "mountPluginNoticeContainer",
      "mountPluginPromptDialog",
      "mountPluginViewHost",
      "parsePluginPayload",
      "pluginEventBus",
      "resetPluginClientState",
      "runPluginCommand",
      "subscribePluginHostClient",
    ],
  },
];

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
      "@workspace/views",
      "@workspace/graph",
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

function isForbiddenSpecifier(specifier: string): boolean {
  if (/\.(?:css|scss|sass|less)$/.test(specifier)) return true;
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

/** Only static imports/re-exports join the boot graph; `import()` is deferred. */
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
  const runtimeNames = exportedNames(
    runtimeFile,
    memoryLoader(new Map([[runtimeFile, runtimeSource]])),
    null,
  );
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

function featureDir(dir: string): string {
  return path.join(FEATURES_ROOT, dir);
}

describe.each(FEATURES)("$dir runtime entry graph", (feature) => {
  const dir = featureDir(feature.dir);

  it("stays free of React, DOM UI, vendors, views, and TSX modules", () => {
    const entry = path.join(dir, "runtime.ts");
    expect(existsSync(entry)).toBe(true);
    const result = collectRuntimeGraph(entry, diskLoader, ROOT);
    expect(result.files.length).toBeGreaterThan(0);
    expect(result.violations).toEqual([]);
  });

  it("exposes the runtime descriptor and activation surface", () => {
    const entry = path.join(dir, "runtime.ts");
    const names = exportedNames(entry);
    expect(names.has(feature.descriptor)).toBe(true);
    expect(names.has(feature.activate)).toBe(true);
  });

  it("has no import-time side-effect statements in the runtime entry", () => {
    const entry = path.join(dir, "runtime.ts");
    const sourceFile = parseSource(entry, readFileSync(entry, "utf8"));
    for (const statement of sourceFile.statements) {
      expect(ts.isExpressionStatement(statement)).toBe(false);
      if (ts.isImportDeclaration(statement)) {
        const specifier = statement.moduleSpecifier;
        expect(
          statement.importClause !== undefined ||
            (ts.isStringLiteral(specifier) && /\.(?:css|json)$/.test(specifier.text)),
        ).toBe(true);
      }
    }
  });

  it("keeps the lazy UI barrel on the legacy allowlist without runtime leaks", () => {
    const indexFile = path.join(dir, "index.ts");
    const runtimeFile = path.join(dir, "runtime.ts");
    const violations = runtimeBarrelViolations(
      indexFile,
      readFileSync(indexFile, "utf8"),
      runtimeFile,
      readFileSync(runtimeFile, "utf8"),
    );
    expect(violations).toEqual([]);
    const names = [...exportedNames(indexFile)].sort();
    expect(names).toEqual([...feature.indexAllowlist].sort());
  });
});

describe("batch 3 runtime graph harness", () => {
  it("rejects transitive React, vendor, UI, views, graph, editor, CSS, and unresolved static imports", () => {
    const files = new Map<string, string>([
      [
        "/fixture/runtime.ts",
        'import { helper } from "./helper";\nexport const value = helper;',
      ],
      ["/fixture/helper.ts", 'export { helper } from "./heavy";'],
      [
        "/fixture/heavy.tsx",
        'import { useState } from "react";\nexport const helper = useState;',
      ],
      [
        "/fixture/ui.ts",
        'import { Button } from "@workspace/ui/components/ui/button";\nexport const button = Button;',
      ],
      [
        "/fixture/views.ts",
        'import { useViewServices } from "@workspace/views/react";\nexport const view = useViewServices;',
      ],
      [
        "/fixture/graph.ts",
        'import { GraphRenderer } from "@workspace/graph";\nexport const renderer = GraphRenderer;',
      ],
      [
        "/fixture/editor.ts",
        'import { EditorView } from "@workspace/editor";\nexport const editor = EditorView;',
      ],
      [
        "/fixture/vendor.ts",
        'import { Excalidraw } from "@excalidraw/excalidraw";\nimport { Calendar } from "@fullcalendar/core";\nimport { Core } from "cytoscape";\nexport const vendor = [Excalidraw, Calendar, Core];',
      ],
      [
        "/fixture/css.ts",
        'import "./theme.css";\nexport const value = 1;',
      ],
      [
        "/fixture/missing.ts",
        'import { gone } from "./not-there";\nexport const value = gone;',
      ],
    ]);
    const loader = memoryLoader(files);
    const violationsFor = (entry: string) =>
      collectRuntimeGraph(entry, loader, null).violations.join("\n");
    expect(violationsFor("/fixture/runtime.ts")).toContain("heavy.tsx");
    expect(violationsFor("/fixture/ui.ts")).toContain("@workspace/ui/components");
    expect(violationsFor("/fixture/views.ts")).toContain("@workspace/views/react");
    expect(violationsFor("/fixture/graph.ts")).toContain("@workspace/graph");
    expect(violationsFor("/fixture/editor.ts")).toContain("@workspace/editor");
    expect(violationsFor("/fixture/vendor.ts")).toContain("@excalidraw");
    expect(violationsFor("/fixture/vendor.ts")).toContain("@fullcalendar");
    expect(violationsFor("/fixture/vendor.ts")).toContain("cytoscape");
    expect(violationsFor("/fixture/css.ts")).toContain("./theme.css");
    expect(violationsFor("/fixture/missing.ts")).toContain(
      "unresolved relative import",
    );
  });

  it("ignores type-only imports/exports and allows deferred dynamic import()", () => {
    const files = new Map<string, string>([
      [
        "/fixture/runtime.ts",
        'import type { ReactNode } from "react";\nimport { type EditorView } from "@workspace/editor";\nexport type Box = ReactNode;\nexport type View = EditorView;\nexport const value = 1;',
      ],
      [
        "/fixture/type-reexport.ts",
        'export type { Heavy } from "./heavy.tsx";\nexport const value = 2;',
      ],
      ["/fixture/heavy.tsx", "export type Heavy = number;"],
      [
        "/fixture/dynamic.ts",
        'export const loadEditor = () => import("@workspace/editor");\nexport const loadReact = () => import("react");\nexport const loadCM = () => import("@codemirror/view");\nexport const loadGraph = () => import("@workspace/graph");\nexport const loadViews = () => import("@workspace/views");\nexport const loadExcalidraw = () => import("@excalidraw/excalidraw");\nexport const loadHelper = () => import("./helper.tsx");',
      ],
    ]);
    const loader = memoryLoader(files);
    const typed = collectRuntimeGraph("/fixture/runtime.ts", loader, null);
    expect(typed.files).toEqual(["/fixture/runtime.ts"]);
    expect(typed.violations).toEqual([]);
    const reexport = collectRuntimeGraph("/fixture/type-reexport.ts", loader, null);
    expect(reexport.files).toEqual(["/fixture/type-reexport.ts"]);
    expect(reexport.violations).toEqual([]);
    const dynamic = collectRuntimeGraph("/fixture/dynamic.ts", loader, null);
    expect(dynamic.files).toEqual(["/fixture/dynamic.ts"]);
    expect(dynamic.violations).toEqual([]);
  });

  it("rejects barrels that re-export runtime symbols or reference the runtime entry", () => {
    const runtimeSource =
      'export const thing = 1;\nexport function activateThing() { return thing; }';
    const named = runtimeBarrelViolations(
      "/fixture/index.ts",
      'export { thing } from "./runtime";',
      "/fixture/runtime.ts",
      runtimeSource,
    );
    expect(named.join("\n")).toContain("re-exports runtime symbol thing");
    expect(named.join("\n")).toContain("references runtime entry");
    const overlap = runtimeBarrelViolations(
      "/fixture/index.ts",
      'export { thing } from "./other";',
      "/fixture/runtime.ts",
      runtimeSource,
    );
    expect(overlap.join("\n")).toContain("re-exports runtime symbol thing");
    expect(overlap.join("\n")).not.toContain("references runtime entry");
    const star = runtimeBarrelViolations(
      "/fixture/index.ts",
      'export * from "./runtime";',
      "/fixture/runtime.ts",
      runtimeSource,
    );
    expect(star.join("\n")).toContain("references runtime entry");
  });
});
