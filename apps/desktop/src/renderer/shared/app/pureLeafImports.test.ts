import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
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
const APP_SHELL_FILES = [
  "apps/desktop/src/renderer/app-shell/registrations.ts",
  "apps/desktop/src/renderer/app-shell/appRuntime.ts",
  "apps/desktop/src/renderer/app-shell/viewServices.ts",
].map((file) => path.resolve(ROOT, file));
const OWNED_ROOTS = [
  "apps/desktop/src/renderer/shared",
  "packages/editor/src",
].map((dir) => path.resolve(ROOT, dir));

const REACT_BEARING_LEAF_BARRELS = new Set([
  "@workspace/utils/react",
  "@workspace/commands/react",
  "@workspace/keybindings/react",
  "@workspace/views/react",
  "@workspace/ui/components/icons",
]);

const REACT_HOOK_MODULE =
  /^@workspace\/(?:utils\/(?:react|useDisposables|eventListener|useDebouncedValue)|commands\/react|keybindings\/(?:react|useKeybindingScope)|views\/react)$/;

const PURE_WORKSPACE_ENTRIES: Record<string, string> = {
  "@workspace/utils": "packages/utils/src/index.ts",
  "@workspace/utils/pure": "packages/utils/src/pure.ts",
  "@workspace/commands": "packages/commands/src/index.ts",
  "@workspace/commands/pure": "packages/commands/src/pure.ts",
  "@workspace/keybindings": "packages/keybindings/src/index.ts",
  "@workspace/keybindings/pure": "packages/keybindings/src/pure.ts",
  "@workspace/icons": "packages/icons/src/index.ts",
  "@workspace/views": "packages/views/src/index.ts",
  "@workspace/views/contracts": "packages/views/src/contracts.ts",
  "@workspace/ui": "packages/ui/src/index.ts",
  "@workspace/ui/components/ui/agent": "packages/ui/src/components/ui/agent.ts",
  "@workspace/ui/lib/afterPaint": "packages/ui/src/lib/afterPaint.ts",
  "@workspace/ui/lib/dom-hit": "packages/ui/src/lib/dom-hit.ts",
  "@workspace/ui/lib/theme": "packages/ui/src/lib/theme.ts",
};

function isReactBearingLeafBarrel(specifier: string): boolean {
  return (
    REACT_BEARING_LEAF_BARRELS.has(specifier) ||
    REACT_HOOK_MODULE.test(specifier)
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

function sourceFileOf(file: string): ts.SourceFile {
  const source = readFileSync(file, "utf8");
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.(?:tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function runtimeSpecifiers(file: string): string[] {
  const sourceFile = sourceFileOf(file);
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
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]!)
    ) {
      specifiers.add(node.arguments[0]!.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...specifiers];
}

function resolveFile(base: string): string | null {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function collectSourceFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  const stat = statSync(dir);
  if (stat.isFile()) {
    if (
      /\.(?:tsx?|jsx?)$/.test(dir) &&
      !/\.test\.(?:tsx?|jsx?)$/.test(dir)
    ) {
      out.push(dir);
    }
    return;
  }
  for (const entry of readdirSync(dir)) {
    collectSourceFiles(path.join(dir, entry), out);
  }
}

function ownedSourceFiles(): string[] {
  const files: string[] = [];
  for (const root of OWNED_ROOTS) collectSourceFiles(root, files);
  for (const file of APP_SHELL_FILES) collectSourceFiles(file, files);
  return files;
}

function isOwnedFile(file: string): boolean {
  return (
    APP_SHELL_FILES.includes(file) ||
    OWNED_ROOTS.some((root) => file === root || file.startsWith(`${root}${path.sep}`))
  );
}

function isUnderPackages(file: string): boolean {
  const packagesRoot = path.resolve(ROOT, "packages");
  return file === packagesRoot || file.startsWith(`${packagesRoot}${path.sep}`);
}

function editorExportEntries(): string[] {
  const pkgPath = path.resolve(ROOT, "packages/editor/package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    main?: string;
    exports?: Record<string, string>;
  };
  const targets = new Set<string>();
  if (pkg.main) targets.add(pkg.main);
  for (const target of Object.values(pkg.exports ?? {})) targets.add(target);
  return [...targets]
    .map((target) => resolveFile(path.resolve(path.dirname(pkgPath), target)))
    .filter((file): file is string => file !== null);
}

function collectGraphReachability(entries: string[]): {
  files: Set<string>;
  violations: string[];
} {
  const files = new Set<string>();
  const violations: string[] = [];
  const queue: Array<{ file: string; chain: string[] }> = entries.map(
    (file) => ({ file, chain: [path.relative(ROOT, file)] }),
  );
  while (queue.length > 0) {
    const { file, chain } = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(?:tsx?|jsx?|mjs|cjs)$/.test(file)) continue;
    for (const specifier of runtimeSpecifiers(file)) {
      if (isReactBearingLeafBarrel(specifier)) {
        violations.push(`${chain.join(" -> ")} -> ${specifier}`);
        continue;
      }
      const workspaceTarget = PURE_WORKSPACE_ENTRIES[specifier];
      if (workspaceTarget) {
        const resolved = resolveFile(path.resolve(ROOT, workspaceTarget));
        if (!resolved) throw new Error(`Missing pure entry ${specifier}`);
        queue.push({
          file: resolved,
          chain: [...chain, path.relative(ROOT, resolved)],
        });
        continue;
      }
      if (!specifier.startsWith(".")) continue;
      const resolved = resolveFile(path.resolve(path.dirname(file), specifier));
      if (!resolved) continue;
      if (!isOwnedFile(resolved) && !isUnderPackages(file)) continue;
      queue.push({
        file: resolved,
        chain: [...chain, path.relative(ROOT, resolved)],
      });
    }
  }
  return { files, violations };
}

describe("boot/leaf pure import graph", () => {
  it("no owned source file imports a React-bearing leaf barrel or hook module", () => {
    const violations: string[] = [];
    for (const file of ownedSourceFiles()) {
      const specifiers = runtimeSpecifiers(file);
      const isReactComponent = specifiers.some(
        (specifier) =>
          specifier === "react" ||
          specifier === "react-dom" ||
          specifier.startsWith("react/") ||
          specifier.startsWith("react-dom/"),
      );
      for (const specifier of specifiers) {
        if (!isReactBearingLeafBarrel(specifier)) continue;
        // React UI components keep React-rendering barrels (shared `Icon`,
        // `LeafHistoryControls`). Boot wiring, pure helpers, and editor
        // modules stay on pure entries.
        if (
          isReactComponent &&
          (specifier === "@workspace/views/react" ||
            specifier === "@workspace/ui/components/icons")
        ) {
          continue;
        }
        violations.push(`${path.relative(ROOT, file)} -> ${specifier}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("boot/runtime callers do not reach React-bearing leaf barrels", () => {
    const { files, violations } = collectGraphReachability([
      ...APP_SHELL_FILES,
      ...editorExportEntries(),
    ]);
    expect(files.size).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  });

  it("does not prefetch rich preview chunks after boot", () => {
    const registrationsPath = path.resolve(
      ROOT,
      "apps/desktop/src/renderer/app-shell/registrations.ts",
    );
    const source = readFileSync(registrationsPath, "utf8");
    expect(source).not.toMatch(/\bsetTimeout\s*\(/);
    expect(source).not.toMatch(/\brequestIdleCallback\b/);
    expect(source).not.toMatch(/\bprefetch\s*\(/);
    for (const preview of [
      "drawing/components/DrawingPreview",
      "kanban/components/KanbanPreview",
      "canvas/components/CanvasPreview",
      "calendar/components/CalendarPreview",
    ]) {
      expect(source).toContain(`import("../features/${preview}")`);
    }
  });
});
