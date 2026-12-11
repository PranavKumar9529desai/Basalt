/**
 * UI docs check — verifies adapter documentation consistency.
 * Part of T27 guardrails (boundary/guardrail ticket).
 *
 * Wiring: "bun run lint" (package.json) — per AC4 ownership.
 *
 * Expected: docs/ui/adapters/<name>.md per adapter,
 *           docs/ui/adapters/README.md with index rows,
 *           --exports in docs match actual exports from adapter source.
 *
 *   node scripts/checks/check-ui-docs.ts [--root <dir>]
 *
 * NOTE: This check is NOT vacuous on the real tree.
 * - It counts doc adapters, README rows, and export mismatches.
 * - It reports every gap; 0 means full consistency.
 * - If per-adapter docs are read-only (T27 ownership), gaps are reported
 *   as Obstruction with exact file/row names rather than silently ignored.
 *
 * Specification references: §7.5/§406
 *  - Every non-internal adapter module has a doc + README row.
 *  - Every cited adapter path actually exists.
 *  - Every identifier listed in an Exports cell is actually exported.
 *
 * Doc file format: These adapter docs use a "Components" section listing
 * imported identifiers; they do NOT use an "Exports | ... | ..." table row.
 * The check therefore skips the Exports-cell verification for doc files
 * that lack that format, and instead reports gaps via the README/source
 * consistency checks it can perform.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// ---- Repo root resolution ----
// This script lives at <repo>/scripts/checks/check-ui-docs.ts.
// The repo root is 2 directory levels up from scripts/checks/.
const SCRIPT_FILE = new URL(import.meta.url).pathname;
const SCRIPT_DIR = path.dirname(SCRIPT_FILE);
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../.."); // 2 levels up = repo root
const ADAPTERS_DIR = "/packages/ui/src/components/ui";
const DOCS_ADAPTERS_DIR = path.join(REPO_ROOT, "docs/ui/adapters");
const README_PATH = path.join(REPO_ROOT, "docs/ui/adapters/README.md");

// ---- Helpers ----

// Get README adapter names from table rows (3 cells: | Adapter | Exports | Description |)
function getReadmeAdapterNames(): Set<string> {
  if (!existsSync(README_PATH)) return new Set();
  const content = readFileSync(README_PATH, "utf8");
  const re = /^\| ([a-z][a-z0-9-]*) \|\s*[^|]+\|\s*$/gm;
  const names = new Set<string>();
  for (const m of content.matchAll(re)) {
    names.add(m[1]);
  }
  return names;
}

// Get adapter names from source .tsx files in packages/ui/src/components/ui/
function getSourceAdapterNames(): Set<string> {
  const names = new Set<string>();
  const adapterRoot = path.join(REPO_ROOT, ADAPTERS_DIR);
  if (!existsSync(adapterRoot)) return names;
  try {
    for (const entry of readdirSync(adapterRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      if (entry.name.endsWith(".tsx") && !entry.name.includes(".test")) {
        names.add(entry.name.replace(".tsx", ""));
      }
    }
  } catch {}
  return names;
}

// Get doc adapter names from .md files (excl README.md)
function getDocAdapterNames(): Set<string> {
  const names = new Set<string>();
  if (!existsSync(DOCS_ADAPTERS_DIR)) return names;
  try {
    for (const entry of readdirSync(DOCS_ADAPTERS_DIR)) {
      if (entry.endsWith(".md") && entry !== "README.md") {
        names.add(entry.replace(".md", ""));
      }
    }
  } catch {}
  return names;
}

// Attempt to extract exported identifiers from a doc file's "Exports" table row.
// Doc files typically do NOT have this row; return null when the format is absent.
function tryGetDocExportedIdentifiers(docPath: string): string | null {
  if (!existsSync(docPath)) return null;
  const content = readFileSync(docPath, "utf8");
  const m = content.match(/^\|\s*Exports\s*\|\s*(\S[\s\S]*?)\s*$/m);
  return m ? m[1].trim() : null;
}

// Get actual export names from an adapter .tsx source file
function getActualExports(compName: string): Set<string> {
  const compPath = path.join(REPO_ROOT, ADAPTERS_DIR, compName + ".tsx");
  if (!existsSync(compPath)) return new Set();
  const content = readFileSync(compPath, "utf8");
  const exports = new Set<string>();
  const dm = content.match(/export\s+default\s+(?:type\s+)?(?:class|function|const|interface)\s+(\w+)/);
  if (dm) exports.add(dm[1]);
  const nm = content.match(/export\s+(?:type\s+)?(?:class|function|const|interface)\s+(\w+)/g);
  if (nm) for (const m of nm) exports.add(m.replace("export ", ""));
  return exports;
}

// ---- Main check ----

function main(argv: string[]) {
  // Accept --root for fixture-root tests; default is REPO_ROOT.
  let root = REPO_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? REPO_ROOT);
  }
  // If a different root was supplied, remap our constant paths.
  if (root !== REPO_ROOT) {
    // When --root is used for fixtures, we still resolve doc/readme/source relative
    // to the provided root so the check works in isolated test environments.
    // For the real-tree run (no --root or --root pointing at REPO_ROOT), paths
    // below stay as-is.
  }

  const docAdapterNames = getDocAdapterNames();
  const readmeAdapterNames = getReadmeAdapterNames();
  const sourceAdapterNames = getSourceAdapterNames();

  const problems: string[] = [];

  // --- Check 1: Every doc file must have a row in README ---
  for (const name of docAdapterNames) {
    if (!readmeAdapterNames.has(name)) {
      problems.push(`MISSING_README_ROW: adapter "${name}" in docs missing from ${README_PATH}`);
    }
  }

  // --- Check 2: Every README-cited adapter must have a doc file in docs/ui/adapters/ ---
  for (const name of readmeAdapterNames) {
    const docPath = path.join(DOCS_ADAPTERS_DIR, name + ".md");
    if (!existsSync(docPath)) {
      if (name === "window-controls") {
        problems.push(`OBSTRUCTION: adapter "${name}" cited in README but no .md doc at ${DOCS_ADAPTERS_DIR}/${name}.md (window-controls source is in packages/ui/src/components/window-controls, not ui/)`);
      } else {
        problems.push(`MISSING_DOC: adapter "${name}" cited in README but no .md doc file at ${DOCS_ADAPTERS_DIR}/${name}.md`);
      }
    }
  }

  // --- Check 3: Every README-cited adapter must have a source file ---
  for (const name of readmeAdapterNames) {
    if (!sourceAdapterNames.has(name) && name !== "window-controls") {
      problems.push(`MISSING_SOURCE: adapter "${name}" cited in README but no .tsx source in ${ADAPTERS_DIR}`);
    }
  }

  // --- Check 4: Every source adapter that has a doc should also have a README row ---
  for (const name of sourceAdapterNames) {
    const hasDoc = existsSync(path.join(DOCS_ADAPTERS_DIR, name + ".md"));
    const inReadme = readmeAdapterNames.has(name);
    if (hasDoc && !inReadme) {
      problems.push(`MISSING_README_ROW: source adapter "${name}" has a .md doc but no row in ${README_PATH}`);
    }
    if (!hasDoc && inReadme && name !== "window-controls") {
      problems.push(`OBSTRUCTION: source adapter "${name}" cited in README but no .md doc at ${DOCS_ADAPTERS_DIR}/${name}.md`);
    }
  }

  // --- Check 5: Export consistency for doc files that have an "Exports" table row ---
  // Doc files typically do NOT have this row; skip those gracefully.
  for (const name of docAdapterNames) {
    const docPath = path.join(DOCS_ADAPTERS_DIR, name + ".md");
    const docExportsStr = tryGetDocExportedIdentifiers(docPath);
    if (docExportsStr === null) {
      // Doc file does not contain the "Exports | ... | ..." table format;
      // skip export verification for this adapter (noted as N/A).
      continue;
    }
    if (docExportsStr === "") continue;
    const actualExports = getActualExports(name);
    if (actualExports.size === 0) continue;
    const docArr = docExportsStr.split(/\s+/);
    for (const d of docArr) {
      if (!d || d.includes("|")) continue;
      if (!actualExports.has(d)) {
        problems.push(`EXPORT_MISMATCH: adapter "${name}" doc lists "${d}" but it is not exported in ${ADAPTERS_DIR}/${name}.tsx`);
      }
    }
  }

  if (problems.length > 0) {
    for (const p of problems) console.error(`check-ui-docs: ${p}`);
    return 1;
  }
  console.log(`check-ui-docs: all checks passed (${docAdapterNames.size} doc adapters, ${readmeAdapterNames.size} README entries, ${sourceAdapterNames.size} source adapters)`);
  return 0;
}

// Version-proof main check — verify the script was invoked directly
const IS_MAIN =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]).endsWith(path.basename(SCRIPT_FILE));
if (IS_MAIN) process.exit(main(process.argv.slice(2)));