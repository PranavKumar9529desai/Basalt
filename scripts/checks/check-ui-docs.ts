/**
 * `check:ui-docs` — keeps the legacy adapter index and adapter docs honest in
 * both directions (spec §7.5), mirroring `scripts/agent/check-docs.ts`.
 *
 * Adapter module: every non-test `packages/ui/src/components/ui/*.tsx` that
 * does not start with the compatibility-stub marker. Stage 4 deleted the
 * first-party React adapters; live controls are the `.ts` vanilla-primitive
 * mounts under `vanilla-primitive/`, and `packages/ui/package.json` exposes
 * explicit subpaths rather than a wildcard adapter export map. `.ts` modules
 * in the folder (`agent.ts`, `popup-placement.ts`) are shared helpers, not
 * adapter components.
 *
 * Contracts:
 *   1. every adapter has `docs/ui/adapters/<name>.md`;
 *   2. every adapter has a row in `docs/ui/adapters/README.md`;
 *   3. every identifier in a README Exports cell is exported by its source;
 *   4. every adapter path cited in a doc or the README exists;
 *   5. stale per-adapter docs and README rows fail even with zero adapters
 *      (the Stage 4 zero-adapter state relies on this).
 *
 * `--root` redirects every path, so fixture trees can prove each failure.
 *
 *   bun scripts/checks/check-ui-docs.ts [--root <dir>]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const ADAPTERS_DIR = "packages/ui/src/components/ui";
const DOCS_DIR = "docs/ui/adapters";
const README = "docs/ui/adapters/README.md";
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const ADAPTER_NAME = /^[a-z0-9-]+$/;

export interface ReadmeRow {
  name: string;
  exportsCell: string;
}

/** Parse `| adapter | Exports |` rows; headers and separators do not match. */
export function readmeRows(markdown: string): ReadmeRow[] {
  const rows: ReadmeRow[] = [];
  for (const line of markdown.split("\n")) {
    const match = /^\|\s*([a-z][a-z0-9-]*)\s*\|\s*([^|]*)\|\s*$/.exec(line);
    if (match) rows.push({ name: match[1]!, exportsCell: match[2]!.trim() });
  }
  return rows;
}

/**
 * Non-test `.tsx` adapter modules, sorted, excluding files that begin with
 * `// Pure non-React compatibility surface.` (Stage 4 left zero adapters).
 */
const COMPATIBILITY_STUB_PREFIX = "// Pure non-React compatibility surface.";

export function adapterModules(root: string): string[] {
  const dir = path.join(root, ADAPTERS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".tsx") && !entry.includes(".test."))
    .map((entry) => entry.slice(0, -".tsx".length))
    .filter((name) => ADAPTER_NAME.test(name))
    .filter((name) => {
      const source = readFileSync(
        path.join(dir, `${name}.tsx`),
        "utf8",
      );
      return !source.startsWith(COMPATIBILITY_STUB_PREFIX);
    })
    .sort();
}

/** Named exports of a source file: declarations plus export lists. */
export function exportedNames(source: string): Set<string> {
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const names = new Set<string>();
  for (const m of text.matchAll(
    /export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.add(m[1]!);
  }
  for (const m of text.matchAll(/export\s+(?:type\s+)?\{([\s\S]*?)\}/g)) {
    for (const part of m[1]!.split(",")) {
      const entry = part.trim().replace(/^type\s+/, "");
      if (entry.length === 0) continue;
      const alias = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(entry);
      names.add(alias ? alias[1]! : entry.split(/\s+/)[0]!);
    }
  }
  return names;
}

function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** Adapter paths cited in prose/code blocks must point at real files. */
function citedAdapterPaths(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/packages\/ui\/src\/components\/ui\/[A-Za-z0-9._/-]+/g)) {
    found.add(m[0].replace(/[.,;:)]+$/, ""));
  }
  return [...found];
}

export function checkUiDocs(root: string): string[] {
  const problems: string[] = [];
  const adapters = adapterModules(root);
  const hasAdaptersDir = existsSync(path.join(root, ADAPTERS_DIR));
  if (!hasAdaptersDir) {
    problems.push(`MISSING_ADAPTERS: no adapter modules under ${ADAPTERS_DIR}`);
  }

  const readmePath = path.join(root, README);
  const readme = readIfExists(readmePath);
  if (readme === null && adapters.length > 0) {
    problems.push(`MISSING_README: ${README}`);
  }
  const rows = readme === null ? [] : readmeRows(readme);
  const rowsByName = new Map(rows.map((row) => [row.name, row]));
  const docsDir = path.join(root, DOCS_DIR);
  const docs = existsSync(docsDir)
    ? readdirSync(docsDir)
        .filter((entry) => entry.endsWith(".md") && entry !== "README.md")
        .map((entry) => entry.slice(0, -".md".length))
    : [];
  const docSet = new Set(docs);

  // Dead per-adapter docs and README rows fail even when zero adapters remain.
  for (const name of docs) {
    if (!adapters.includes(name)) {
      problems.push(
        `DEAD_ADAPTER_DOC: ${DOCS_DIR}/${name}.md has no adapter module`,
      );
    }
  }

  // 1 + 2: every adapter has a doc and a README row.
  for (const name of adapters) {
    if (!docSet.has(name)) {
      problems.push(`MISSING_DOC: adapter "${name}" has no ${DOCS_DIR}/${name}.md`);
    }
    if (!rowsByName.has(name)) {
      problems.push(`MISSING_README_ROW: adapter "${name}" has no row in ${README}`);
    }
  }

  // 3: every identifier in a README Exports cell is really exported.
  for (const row of rows) {
    const sourcePath = path.join(root, ADAPTERS_DIR, `${row.name}.tsx`);
    const source = readIfExists(sourcePath);
    if (source === null) {
      problems.push(`MISSING_SOURCE: README row "${row.name}" has no ${ADAPTERS_DIR}/${row.name}.tsx`);
      continue;
    }
    const actual = exportedNames(source);
    if (row.exportsCell.length === 0) {
      problems.push(`EMPTY_EXPORTS_CELL: README row "${row.name}" lists no exports`);
      continue;
    }
    for (const raw of row.exportsCell.split(",")) {
      const identifier = raw.trim();
      if (identifier.length === 0) continue;
      if (!IDENTIFIER.test(identifier)) {
        problems.push(
          `MALFORMED_EXPORTS_CELL: README row "${row.name}" has "${identifier}" (expected comma-separated identifiers)`,
        );
      } else if (!actual.has(identifier)) {
        problems.push(
          `EXPORT_MISMATCH: README row "${row.name}" lists "${identifier}" but ${ADAPTERS_DIR}/${row.name}.tsx does not export it`,
        );
      }
    }
  }

  // README rows naming an adapter that no longer exists.
  for (const row of rows) {
    if (!adapters.includes(row.name)) {
      problems.push(`DEAD_ADAPTER_ROW: README row "${row.name}" has no adapter module`);
    }
  }

  // 4: every cited adapter path exists (README + per-adapter docs).
  const cited = new Map<string, string>();
  if (readme !== null) {
    for (const p of citedAdapterPaths(readme)) cited.set(p, README);
  }
  for (const name of docs) {
    const text = readIfExists(path.join(docsDir, `${name}.md`));
    if (text === null) continue;
    for (const p of citedAdapterPaths(text)) cited.set(p, `${DOCS_DIR}/${name}.md`);
  }
  for (const [relativePath, where] of cited) {
    if (!existsSync(path.join(root, relativePath))) {
      problems.push(`DEAD_ADAPTER_PATH: ${where} cites "${relativePath}" which does not exist`);
    }
  }

  return problems;
}

export function main(argv: string[]): number {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root") continue;
    const value = argv[i + 1];
    if (value === undefined) {
      console.error("check-ui-docs: --root needs a directory");
      return 2;
    }
    root = path.resolve(value);
    i += 1;
  }

  const problems = checkUiDocs(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-ui-docs: ${problem}`);
    return 1;
  }
  console.log(
    `check-ui-docs: OK (${adapterModules(root).length} adapters documented, README exports verified)`,
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
