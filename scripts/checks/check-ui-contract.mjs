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
 *    module (`search-input`, `PromptHeader`, `input`), so a new search field
 *    cannot clone the clear affordance instead of using `SearchInput`.
 *
 *   node scripts/checks/check-ui-contract.mjs [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

/** Repo-relative paths that a completed deletion must leave absent. */
export const DELETED_MODULES = [
  "packages/ui/src/components/pane-filter-input.tsx",
  "packages/ui/src/components/filterable-picker",
  "packages/ui/src/components/prompt/nodeDom.ts",
  "packages/ui/src/components/prompt/glyphDom.ts",
  "packages/ui/src/lib/promptVirtualizer.ts",
];

/** Modules allowed to import InputClearButton (basename, no extension). */
export const INPUT_CLEAR_ALLOWLIST = new Set(["search-input", "PromptHeader", "input"]);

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

export function checkUiContract(root) {
  return [
    ...checkDeletedModules(root),
    ...checkInputClearImporters(root),
    ...checkReducedMotion(root),
    ...checkFloatingSurfacePolarity(root),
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
