#!/usr/bin/env node
/**
 * UI contract check — the source-level half of the boundary guardrails
 * (spec §7.5). Two contracts:
 *
 * 1. Deleted modules stay deleted. `PaneFilterInput` and the whole
 *    `filterable-picker/` directory were replaced by `SearchInput` /
 *    `SearchablePicker`, and the prompt migration removed `nodeDom.ts`
 *    (React-node renderer), `glyphDom.ts` (prompt-only glyph wrapper) and
 *    `promptVirtualizer.ts` (custom virtualizer); their paths must never
 *    reappear.
 * 2. `InputClearButton` has exactly one job and a small set of consumers.
 *    Every import of it (or its vanilla builder) must live in an allowlisted
 *    module (`PromptHeader`), so a new search field cannot clone the clear
 *    affordance instead of using `SearchInput`.
 * 3. Stage 4 final contract: first-party source imports no React/React DOM/
 *    scheduler/@ui-sdk/react (only `features/drawing/excalidrawMount.ts` is
 *    exempt), zero first-party .tsx/.jsx or JSX anywhere, and legacy view
 *    bridge/service-locator names stay absent.
 *
 *   node scripts/checks/check-ui-contract.mjs [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

/** Repo-relative paths that a completed deletion must leave absent. */
export const DELETED_MODULES = [
  "packages/ui/src/components/pane-filter-input.tsx",
  "packages/ui/src/components/filterable-picker",
  "packages/ui/src/components/prompt/nodeDom.ts",
  "packages/ui/src/components/prompt/glyphDom.ts",
  "packages/ui/src/lib/promptVirtualizer.ts",
  "packages/views",
  "packages/views/package.json",
  "packages/views/README.md",
  "packages/views/tsconfig.json",
  "packages/views/src",
  "packages/views/src/index.ts",
  "packages/views/src/contracts.ts",
  "packages/views/src/react.ts",
  "packages/views/src/services/viewServicesStore.ts",
  "packages/views/src/services/pickerServicesStore.ts",
  "packages/views/src/services/useViewServices.ts",
  "packages/views/src/services/usePickerServices.ts",
  "apps/desktop/src/renderer/app-shell/legacyViewBridge.ts",
  "apps/desktop/src/renderer/app-shell/legacyViewBridge.test.ts",
  "apps/desktop/src/renderer/app-shell/reactEscapeRoot.tsx",
  "apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx",
  "apps/desktop/src/renderer/features/folder-view/components/native/folderBreadcrumbs.ts",
  "apps/desktop/src/renderer/features/folder-view/components/native/folderHistoryControls.ts",
  "apps/desktop/src/renderer/features/bases/components/native/segmented.ts",
];

/** Legacy globals/service locators removed in Stage 4; identifiers stay gone. */
export const LEGACY_SYMBOLS = [
  "LegacyViewBridge",
  "getViewServices",
  "getViewEndpoints",
  "getSharedEndpoints",
  "getBootEndpoints",
  "installViewServices",
  "installPickerServices",
  "getPickerServices",
  "viewServicesStore",
  "pickerServicesStore",
  "useViewServices",
  "usePickerServices",
];

/** Modules allowed to import InputClearButton (basename, no extension). */
export const INPUT_CLEAR_ALLOWLIST = new Set(["PromptHeader"]);

const SOURCE_ROOTS = ["apps/desktop/src", "packages/ui/src"];
const MOTION_ROOTS = ["apps/desktop/src", "packages/ui/src", "packages/editor/src"];
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-bench", "dist-packages", "target", ".git"]);
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const MOTION_EXTENSIONS = new Set([".css", ".ts", ".tsx"]);

/** Floating overlay owners that must sit on --sat-editor-popover-bg, never recessed --sat-surface-2. */
export const FLOATING_SURFACE_OWNERS = [
  "packages/ui/src/components/ui/popup-placement.ts",
  "packages/ui/src/lib/dialogClasses.ts",
  "packages/editor/src/suggestions/slash-menu.ts",
  "apps/desktop/src/renderer/features/editor/lib/popover/manager.ts",
];

/** Filenames that splinter type declarations into sidecar files. */
export const LEGACY_TYPES_FILENAME_ALLOWLIST = new Set([
  "apps/desktop/src/renderer/shared/agent/tools/probe-types.ts",
  "packages/editor/src/block-widgets/dql-types.ts",
  "packages/editor/src/block-widgets/query-types.ts",
  "packages/editor/src/block-widgets/task-query-types.ts",
]);
const TYPES_FILENAME_SCAN_ROOTS = [
  "apps/desktop/src",
  "packages",
  "scripts",
];

/** The vanilla primitive mount surface and its mandatory agent-parity test. */
export const VANILLA_PRIMITIVE_DIR =
  "packages/ui/src/components/ui/vanilla-primitive";
export const VANILLA_PRIMITIVE_AGENT_TEST =
  "packages/ui/src/components/ui/vanilla-primitive.agent.test.ts";

/**
 * Statements that bind or forward InputClearButton, including multi-line ones:
 * a direct import, a named re-export, and a star re-export of the clear
 * button module (which forwards every export without naming it).
 */
const CLEAR_SYMBOL = String.raw`(?:InputClearButton|createInputClearButtonElement)`;
const INPUT_CLEAR_BINDINGS = [
  new RegExp(String.raw`import\s+(?:[^;]*?\b${CLEAR_SYMBOL}\b[^;]*?)\s+from\s+["']([^"']+)["']`, "g"),
  new RegExp(String.raw`export\s+(?:type\s+)?\{[^}]*?\b${CLEAR_SYMBOL}\b[^}]*?\}\s+from\s+["']([^"']+)["']`, "g"),
  /export\s+\*\s+(?:as\s+\w+\s+)?from\s+["']([^"']*input-clear-button(?:\.(?:ts|tsx|js|jsx|mts|cts))?)["']/g,
];

function walk(dir, extensions = SOURCE_EXTENSIONS) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full, extensions));
    else if (extensions.has(path.extname(full))) out.push(full);
  }
  return out;
}

/** Deleted modules are checked by path, file or whole directory. */
export function checkDeletedModules(root) {
  const problems = [];
  for (const rel of DELETED_MODULES) {
    if (existsSync(path.join(root, rel))) {
      problems.push(`DELETED_MODULE_STILL_EXISTS: ${rel} still present`);
    }
  }
  return problems;
}

/** Every InputClearButton import must come from an allowlisted module. */
export function checkInputClearImporters(root) {
  const problems = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    for (const file of walk(path.join(root, sourceRoot))) {
      // A module's own test imports it relatively; that is not a consumer.
      if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) continue;
      const contents = readFileSync(file, "utf8");
      for (const pattern of INPUT_CLEAR_BINDINGS) {
        for (const match of contents.matchAll(pattern)) {
          const importer = path.basename(file, path.extname(file));
          if (!INPUT_CLEAR_ALLOWLIST.has(importer)) {
            problems.push(
              `INPUT_CLEAR_NON_ALLOWLIST: ${path.relative(root, file)} imports or re-exports InputClearButton from "${match[1]}" (allowlist: ${[...INPUT_CLEAR_ALLOWLIST].join(", ")})`,
            );
          }
        }
      }
    }
  }
  return problems;
}

/** Every file declaring @keyframes must also respect prefers-reduced-motion. */
export function checkReducedMotion(root) {
  const problems = [];
  for (const motionRoot of MOTION_ROOTS) {
    for (const file of walk(path.join(root, motionRoot), MOTION_EXTENSIONS)) {
      if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) continue;
      const contents = readFileSync(file, "utf8");
      if (!/@keyframes\s+[a-zA-Z0-9_-]+/.test(contents)) continue;
      if (!contents.includes("prefers-reduced-motion")) {
        problems.push(
          `REDUCED_MOTION_MISSING: ${path.relative(root, file)} defines @keyframes without a prefers-reduced-motion fallback`,
        );
      }
    }
  }
  return problems;
}

/** Floating overlay surfaces must use --sat-editor-popover-bg, never recessed --sat-surface-2. */
export function checkFloatingSurfacePolarity(root) {
  const problems = [];
  for (const rel of FLOATING_SURFACE_OWNERS) {
    const full = path.join(root, rel);
    if (!existsSync(full)) continue;
    const contents = readFileSync(full, "utf8");
    if (/bg-\[var\(--sat-surface-2\)\]|backgroundColor:\s*["']var\(--sat-surface-2\)["']|background:\s*["']var\(--sat-surface-2\)["']/.test(contents)) {
      problems.push(
        `FLOATING_SURFACE_RECESSED_BG: ${rel} uses recessed --sat-surface-2 on a floating overlay; use --sat-editor-popover-bg instead`,
      );
    }
  }
  return problems;
}

const RAW_FLOATING_SHADOW_RE = /(^|[^\w-])shadow-(?:lg|xl|2xl)\b/;

/** Floating chrome pairs --sat-shadow-* tokens with its hairline/surface. */
export function checkRawFloatingShadows(root) {
  const problems = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    for (const file of walk(path.join(root, sourceRoot))) {
      const rel = path.relative(root, file);
      if (isTestPath(rel)) continue;
      const contents = readFileSync(file, "utf8");
      if (RAW_FLOATING_SHADOW_RE.test(contents)) {
        problems.push(
          `RAW_FLOATING_SHADOW: ${rel} uses an untokenized shadow class; use --sat-shadow-md/--sat-shadow-lg instead`,
        );
      }
    }
  }
  return problems;
}

const REACT_IMPORT_RE =
  /^(?:react|react-dom|scheduler)(?:\/|$)|^@ui-sdk\/react(?:\/|$)|^@workspace\/views(?:\/|$)|^@workspace\/(?:utils|commands|keybindings)\/react(?:-entry)?$/;

const LEGACY_VIEW_MODULE_RE = /^@workspace\/views(?:\/|$)/;

function isTestPath(rel) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

/** The sole renderer module allowed to import React (Excalidraw.createElement). */
const REACT_IMPORT_ALLOWLIST = new Set([
  "apps/desktop/src/renderer/features/drawing/excalidrawMount.ts",
]);

function parseSource(file) {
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

function collectModuleSpecifiers(sourceFile, out) {
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      out.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push(node.arguments[0].text);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteral(arg.literal)) {
        out.push(arg.literal.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

function walkRepoSource(root, relativeRoot, out) {
  for (const file of walk(path.join(root, relativeRoot))) {
    out.push(file);
  }
}

/** Stage 4 final gate: zero .tsx/.jsx under renderer; no non-test JSX under packages/ui. */
export function checkFirstPartyFileTypes(root) {
  const problems = [];
  const files = [];
  walkRepoSource(root, "packages/ui/src", files);
  walkRepoSource(root, "apps/desktop/src/renderer", files);
  for (const file of files) {
    const ext = path.extname(file);
    if (ext !== ".tsx" && ext !== ".jsx") continue;
    const rel = path.relative(root, file).split(path.sep).join("/");
    const renderer = rel.startsWith("apps/desktop/src/renderer/");
    if (!renderer && isTestPath(rel)) continue;
    problems.push(
      renderer
        ? `FIRST_PARTY_TSX: ${rel} is a .tsx/.jsx module; renderer source has zero JSX files and is pure TypeScript/DOM`
        : `FIRST_PARTY_TSX: ${rel} is a .tsx/.jsx module; first-party UI is vanilla TypeScript/DOM`,
    );
  }
  return problems;
}

/** Stage 4 final gate: React imports only in excalidrawMount.ts; zero JSX anywhere. */
export function checkFirstPartyReact(root) {
  const problems = [];
  const files = [];
  walkRepoSource(root, "apps/desktop/src", files);
  walkRepoSource(root, "packages", files);
  for (const file of files) {
    if (!/\.(?:[cm]?[jt]sx?)$/.test(file)) continue;
    const rel = path.relative(root, file).split(path.sep).join("/");
    const sourceFile = parseSource(file);
    if (!REACT_IMPORT_ALLOWLIST.has(rel)) {
      const specifiers = [];
      collectModuleSpecifiers(sourceFile, specifiers);
      for (const specifier of specifiers) {
        if (!REACT_IMPORT_RE.test(specifier)) continue;
        problems.push(
          `FIRST_PARTY_REACT: ${rel} imports forbidden React/vendor module "${specifier}" (React is allowed only in apps/desktop/src/renderer/features/drawing/excalidrawMount.ts)`,
        );
      }
    }
    let hasJsx = false;
    const visit = (node) => {
      if (
        ts.isJsxElement(node) ||
        ts.isJsxSelfClosingElement(node) ||
        ts.isJsxFragment(node)
      ) {
        hasJsx = true;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    if (hasJsx) {
      problems.push(
        `FIRST_PARTY_JSX: ${rel} contains JSX; first-party source has zero JSX (Excalidraw mounts via React.createElement in excalidrawMount.ts)`,
      );
    }
  }
  return problems;
}

/** Stage 4 final gate: deleted legacy bridge/service-locator identifiers stay absent. */
export function checkLegacySymbols(root) {
  const problems = [];
  const files = [];
  walkRepoSource(root, "apps/desktop/src", files);
  walkRepoSource(root, "packages", files);
  const banned = new Set(LEGACY_SYMBOLS);
  for (const file of files) {
    if (!/\.(?:[cm]?[jt]sx?)$/.test(file)) continue;
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (isTestPath(rel)) continue;
    const sourceFile = parseSource(file);
    const visit = (node) => {
      if (ts.isIdentifier(node) && banned.has(node.text)) {
        problems.push(
          `LEGACY_SYMBOL: ${rel} references removed service-locator/bridge symbol "${node.text}"`,
        );
      }
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier) &&
        LEGACY_VIEW_MODULE_RE.test(node.moduleSpecifier.text)
      ) {
        problems.push(
          `LEGACY_VIEW_IMPORT: ${rel} imports removed module "${node.moduleSpecifier.text}"`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return problems;
}

/** Sidecar `*.types.ts` / `*-types.ts` modules are banned; keep types beside their owner. */
export function checkForbiddenTypesFilenames(root) {
  const problems = [];
  for (const sourceRoot of TYPES_FILENAME_SCAN_ROOTS) {
    for (const file of walk(path.join(root, sourceRoot))) {
      const base = path.basename(file);
      if (!base.endsWith(".types.ts") && !base.endsWith("-types.ts")) continue;
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (LEGACY_TYPES_FILENAME_ALLOWLIST.has(rel)) continue;
      problems.push(
        `FORBIDDEN_TYPES_FILENAME: ${rel} uses a banned .types.ts/-types.ts sidecar filename`,
      );
    }
  }
  return problems;
}

/** Every vanilla-primitive mount must be exercised by the agent parity test. */
export function checkVanillaPrimitiveAgentParity(root) {
  const problems = [];
  const mounts = new Set();
  const primitiveDir = path.join(root, VANILLA_PRIMITIVE_DIR);
  if (existsSync(primitiveDir)) {
    for (const file of walk(primitiveDir)) {
      if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) continue;
      const contents = readFileSync(file, "utf8");
      for (const match of contents.matchAll(
        /export\s+(?:async\s+)?function\s+(mountVanilla[A-Za-z0-9_]*)/g,
      )) {
        mounts.add(match[1]);
      }
      for (const match of contents.matchAll(
        /export\s+const\s+(mountVanilla[A-Za-z0-9_]*)\s*=/g,
      )) {
        mounts.add(match[1]);
      }
    }
  }
  for (const sourceRoot of ["apps/desktop/src", "packages/ui/src", "packages/editor/src"]) {
    for (const file of walk(path.join(root, sourceRoot))) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (rel === VANILLA_PRIMITIVE_AGENT_TEST) continue;
      if (!/\.(?:[cm]?[jt]sx?)$/.test(file)) continue;
      const contents = readFileSync(file, "utf8");
      for (const match of contents.matchAll(/\bmountVanilla[A-Z][A-Za-z0-9_]*\b/g)) {
        mounts.add(match[0]);
      }
    }
  }
  if (mounts.size === 0) return problems;
  const parityPath = path.join(root, VANILLA_PRIMITIVE_AGENT_TEST);
  if (!existsSync(parityPath)) {
    problems.push(
      `VANILLA_PRIMITIVE_AGENT_PARITY: ${VANILLA_PRIMITIVE_AGENT_TEST} is missing`,
    );
    return problems;
  }
  const parity = readFileSync(parityPath, "utf8");
  for (const mount of [...mounts].sort()) {
    if (!new RegExp(`\\b${mount}\\b`).test(parity)) {
      problems.push(
        `VANILLA_PRIMITIVE_AGENT_PARITY: ${mount} is not exercised in ${VANILLA_PRIMITIVE_AGENT_TEST}`,
      );
    }
  }
  return problems;
}

export function checkUiContract(root) {
  return [
    ...checkDeletedModules(root),
    ...checkInputClearImporters(root),
    ...checkReducedMotion(root),
    ...checkFloatingSurfacePolarity(root),
    ...checkRawFloatingShadows(root),
    ...checkFirstPartyFileTypes(root),
    ...checkFirstPartyReact(root),
    ...checkLegacySymbols(root),
    ...checkForbiddenTypesFilenames(root),
    ...checkVanillaPrimitiveAgentParity(root),
  ];
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-ui-contract: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }

  const problems = checkUiContract(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-ui-contract: ${problem}`);
    return 1;
  }
  console.log(
    `check-ui-contract: OK (${DELETED_MODULES.length} deleted modules absent, InputClearButton importers allowlisted)`,
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
