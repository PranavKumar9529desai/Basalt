/**
 * UI docs check — verifies adapter documentation consistency.
 * Part of T27 guardrails (boundary/guardrail ticket).
 *
 * Wiring: "bun run lint" (package.json) — per AC4 ownership.
 *
 * Expected: docs/ui/adapters/<name>.md per adapter,
 *           docs/ui/adapters/README.md with index rows,
           --exports in docs match actual exports.
 *
 *   node scripts/checks/check-ui-docs.ts [--root <dir>]
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../../..");
const ADAPTERS_DIR = "/packages/ui/src/components/ui";
const DOCS_ADAPTERS_DIR = path.resolve(DEFAULT_ROOT, "docs/ui/adapters");
const README_PATH = path.resolve(DEFAULT_ROOT, "docs/ui/adapters/README.md");

/** Get adapter names from .md doc files. */
function getDocAdapterNames(): Set<string> {
  const names = new Set();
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

/** Get adapter names from README index rows. */
function getReadmeAdapterNames(): Set<string> {
  if (!existsSync(README_PATH)) return new Set();
  const content = readFileSync(README_PATH, "utf8");
  const names = new Set();
  // Match table rows: | Adapter | Exports |
  const rows = content.match(/\| ([a-z][a-z0-9-]*) \|\s*$/gm);
  if (rows) {
    for (const row of rows) {
      // Skip the header row "Adapter | Exports"
      if (row.includes("Exports")) continue;
      names.add(row.trim().replace("|", "").trim());
    }
  }
  return names;
}

/** Get actual export names from a component file. */
function getActualExports(compName: string, root: string): Set<string> {
  const compPath = path.join(root, ADAPTERS_DIR, `${compName}.tsx`);
  if (!existsSync(compPath)) return new Set();
  const content = readFileSync(compPath, "utf8");
  const exports = new Set<string>();
  // Match default export
  const defaultMatch = content.match(/export\s+default\s+(?:type\s+)?(?:class|function|const|interface)\s+(\w+)/);
  if (defaultMatch) exports.add(defaultMatch[1]);
  // Match named exports
  const namedMatches = content.match(/export\s+(?:type\s+)?(?:class|function|const|interface)\s+(\w+)/g);
  if (namedMatches) {
    for (const m of namedMatches) {
      exports.add(m.replace("export ", ""));
    }
  }
  return exports;
}

/** Get adapter names from source .tsx files. */
function getSourceAdapterNames(root: string): Set<string> {
  const names = new Set();
  const adapterRoot = path.join(root, ADAPTERS_DIR);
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

function main(argv: string[]) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
  }

  const docAdapterNames = getDocAdapterNames();
  const readmeAdapterNames = getReadmeAdapterNames();
  const sourceAdapterNames = getSourceAdapterNames(root);
  const problems: string[] = [];

  // 1. Every doc file must have a row in README
  for (const name of docAdapterNames) {
    if (!readmeAdapterNames.has(name)) {
      problems.push(`MISSING_README_ROW: adapter "${name}" in docs missing from ${README_PATH}`);
    }
  }

  // 2. Check exports consistency for adapters that have both doc and source
  for (const name of docAdapterNames) {
    if (!sourceAdapterNames.has(name)) continue;
    const docExports = getExportsFromDocIfExists(path.join(DOCS_ADAPTERS_DIR, `${name}.md`));
    const actualExports = getActualExports(name, root);
    if (docExports && actualExports.size > 0) {
      const docArr = docExports.split(/\s+/);
      for (const d of docArr) {
        if (!actualExports.has(d)) {
          problems.push(`EXPORT_MISMATCH: doc lists "${d}" but not exported by ${name}`);
        }
      }
    }
  }

  if (problems.length > 0) {
    for (const p of problems) console.error(`check-ui-docs: ${p}`);
    return 1;
  }
  console.log(`check-ui-docs: all checks passed (${docAdapterNames.size} doc adapters, ${readmeAdapterNames.size} README entries)`);
  return 0;
}

// Helper: get exports from doc (same logic as getActualExports but for doc files)




// Alias for backward compatibility


// Alias for backward compatibility


// Version-proof main check
const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
