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

const PURE_ENTRIES = {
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
} as const;

const BANNED_MODULE =
  /^(?:react(?:\/|$)|react-dom(?:\/|$)|@ui-sdk\/react(?:\/|$))/;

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

function runtimeSpecifiers(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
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

function resolveWorkspaceSpecifier(specifier: string): string {
  const [, packageDir, ...rest] = specifier.split("/");
  const pkgJsonPath = path.join(ROOT, "packages", packageDir!, "package.json");
  if (!existsSync(pkgJsonPath)) {
    throw new Error(`Unmapped workspace package in pure graph: ${specifier}`);
  }
  const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
    exports?: Record<string, string>;
    main?: string;
  };
  const subpath = rest.length > 0 ? `./${rest.join("/")}` : ".";
  const target = pkg.exports?.[subpath] ?? (subpath === "." ? pkg.main : undefined);
  if (!target) {
    throw new Error(`Unmapped workspace subpath in pure graph: ${specifier}`);
  }
  const resolved = resolveFile(path.resolve(path.dirname(pkgJsonPath), target));
  if (!resolved) {
    throw new Error(`Missing workspace export target for ${specifier}: ${target}`);
  }
  return resolved;
}

function resolveSpecifier(fromFile: string, specifier: string): string | "external" {
  if (BANNED_MODULE.test(specifier)) return "external";
  if (specifier.startsWith("@workspace/")) {
    return resolveWorkspaceSpecifier(specifier);
  }
  if (specifier.startsWith(".")) {
    const resolved = resolveFile(path.resolve(path.dirname(fromFile), specifier));
    if (!resolved) {
      throw new Error(`Unresolved relative import ${specifier} from ${fromFile}`);
    }
    return resolved;
  }
  if (specifier.endsWith(".json") || specifier.endsWith(".css")) {
    return resolveFile(path.resolve(path.dirname(fromFile), specifier)) ?? "external";
  }
  return "external";
}

function collectGraph(entry: string): { files: Set<string>; banned: string[] } {
  const files = new Set<string>();
  const banned: string[] = [];
  const queue: Array<{ file: string; chain: string[] }> = [
    { file: path.resolve(ROOT, entry), chain: [entry] },
  ];
  while (queue.length > 0) {
    const { file, chain } = queue.shift()!;
    if (files.has(file)) continue;
    if (!existsSync(file)) {
      throw new Error(`Missing graph module ${file} via ${chain.join(" -> ")}`);
    }
    files.add(file);
    if (!/\.(?:tsx?|jsx?|mjs|cjs)$/.test(file)) continue;
    for (const specifier of runtimeSpecifiers(file)) {
      if (BANNED_MODULE.test(specifier)) {
        banned.push(`${chain.join(" -> ")} -> ${specifier}`);
        continue;
      }
      const resolved = resolveSpecifier(file, specifier);
      if (resolved === "external") continue;
      const relative = path.relative(ROOT, resolved);
      queue.push({ file: resolved, chain: [...chain, relative] });
    }
  }
  return { files, banned };
}

describe("pure leaf package entries", () => {
  for (const [entry, entryFile] of Object.entries(PURE_ENTRIES)) {
    it(`${entry} has no transitive React, react-dom, or @ui-sdk/react dependency`, () => {
      const { files, banned } = collectGraph(entryFile);
      expect(files.size, `${entry} graph was unexpectedly tiny`).toBeGreaterThan(2);
      expect(banned).toEqual([]);
    });
  }

  it("keeps React exports on explicit react subpaths and main barrels pure", async () => {
    const utils = await import("@workspace/utils");
    expect(utils.DisposableStore).toBeTypeOf("function");
    expect("useDisposables" in utils).toBe(false);
    expect("useEventListener" in utils).toBe(false);
    const utilsReact = await import("@workspace/utils/react");
    expect(utilsReact.useDisposables).toBeTypeOf("function");
    expect(utilsReact.useEventListener).toBeTypeOf("function");

    const commands = await import("@workspace/commands");
    expect(commands.CommandService).toBeTypeOf("function");
    expect("useRecentCommands" in commands).toBe(false);
    expect("resolveIcon" in commands).toBe(false);
    const commandsReact = await import("@workspace/commands/react");
    expect(commandsReact.useRecentCommands).toBeTypeOf("function");
    expect(commandsReact.resolveIcon).toBeTypeOf("function");

    const keybindings = await import("@workspace/keybindings");
    expect(keybindings.KeybindingService).toBeTypeOf("function");
    expect("useKeybindingService" in keybindings).toBe(false);
    const keybindingsReact = await import("@workspace/keybindings/react");
    expect(keybindingsReact.useKeybindingService).toBeTypeOf("function");
    expect(keybindingsReact.useKeybindingScope).toBeTypeOf("function");

    const icons = await import("@workspace/icons");
    expect(icons.createIconSvg).toBeTypeOf("function");
    expect(icons.resolveIconName).toBeTypeOf("function");
    const ui = await import("@workspace/ui");
    expect(ui.cn).toBeTypeOf("function");
    expect("useEventListener" in ui).toBe(false);
    const uiIcons = await import("@workspace/ui/components/icons");
    expect(uiIcons.Icon).toBeTypeOf("function");
    expect(uiIcons.resolveIcon).toBeTypeOf("function");
    expect(uiIcons.createIconSvg).toBe(icons.createIconSvg);

    const contracts = await import("@workspace/views/contracts");
    expect(contracts.DocumentAuthority).toBeTypeOf("function");
    const views = await import("@workspace/views");
    expect(views.DocumentAuthority).toBe(contracts.DocumentAuthority);
    expect("useViewServices" in views).toBe(false);
    const viewsReact = await import("@workspace/views/react");
    expect(viewsReact.useViewServices).toBeTypeOf("function");
  });
});
