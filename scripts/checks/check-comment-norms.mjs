#!/usr/bin/env node
/**
 * Comment-norm ledger.
 *
 * A rule stated in a comment is an authority no machine can check, sitting in
 * exactly one directory, with no severity and no fix. Agents read the nearest
 * example, not the farthest document, so those comments become patterns:
 * "Invariant: no vertical margin on block widgets" was copied into five files
 * while the same rule already existed as `basalt/no-vertical-margin-in-editor-theme`.
 *
 * The fix is not fewer words in general \u2014 it is fewer *norms* in code. A norm
 * belongs in a lint rule, a check script, or CONVENTIONS; the comment keeps
 * only the local constraint ("this must attach inside pointerdown or the first
 * move is dropped").
 *
 * This check counts normative comment lines per file against a committed,
 * shrink-only ledger:
 *   - a file that gains a normative line fails;
 *   - a file missing from the ledger fails if it has any;
 *   - losing lines is free, and the ledger can be tightened with `--update`.
 *
 * The ledger is one entry file per ledgered source file under
 * `scripts/checks/comment-norms.allow/<repo-relative path>.json`; the entry
 * holds the allowed count as a JSON number. Adding a normative file adds
 * only its own entry file, at its current count; never raise an existing one.
 *
 *   node scripts/checks/check-comment-norms.mjs [--root <dir>] [--update]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const ROOTS = ["apps/desktop/src", "packages"];
const EXTENSIONS = new Set([".ts", ".tsx", ".mjs"]);
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-bench",
  "dist-packages",
  "target",
  ".git",
]);
const GENERATED = [
  /\.gen\.ts$/,
  /\.generated\.ts$/,
  /packages\/platform\/src\/generated\//,
];

/** Vocabulary that turns a comment into an instruction for *other* code. */
const NORMATIVE =
  /\b(must|never|always|should|prefer|avoid|do not|don't|invariant)\b/;

const COMMENT_LINE = /^\s*(?:\/\/|\*|\/\*)/;
/** Suppressions are covered by check-suppressions.mjs, not by this ledger. */
const SUPPRESSION = /\b(?:eslint|oxlint)-disable\b/;
/** `shortcut:` / `ponytail:` markers name their own limit \u2014 a decision, not drift. */
const MARKED_SHORTCUT = /\b(?:shortcut|ponytail):/;

/** @returns {string[]} */
function walk(dir) {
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
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (
      EXTENSIONS.has(path.extname(full)) &&
      !/\.(test|spec|bench)\.[cm]?[jt]sx$/.test(full) &&
      !GENERATED.some((re) => re.test(full))
    ) {
      out.push(full);
    }
  }
  return out;
}

/** @returns {Record<string, number>} */
function scan(root) {
  const counts = {};
  for (const relativeRoot of ROOTS) {
    for (const file of walk(path.join(root, relativeRoot))) {
      let count = 0;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!COMMENT_LINE.test(line)) continue;
        if (SUPPRESSION.test(line)) continue;
        if (MARKED_SHORTCUT.test(line)) continue;
        if (NORMATIVE.test(line)) count += 1;
      }
      if (count > 0)
        counts[
          path.posix.join(
            relativeRoot,
            path
              .relative(path.join(root, relativeRoot), file)
              .split(path.sep)
              .join("/"),
          )
        ] = count;
    }
  }
  return counts;
}

function allowDir(root) {
  return path.join(root, "scripts/checks/comment-norms.allow");
}

function toPosix(relative) {
  return relative.split(path.sep).join("/");
}

function pruneEmptyDirs(dir, stopAt) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) pruneEmptyDirs(full, stopAt);
  }
  if (dir !== stopAt && readdirSync(dir).length === 0) rmdirSync(dir);
}

/** @returns {Record<string, number>} */
function readLedger(root) {
  const dir = allowDir(root);
  const ledger = {};
  const walkAllow = (current) => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      if (statSync(full).isDirectory()) {
        walkAllow(full);
      } else if (entry.endsWith(".json")) {
        const source = toPosix(path.relative(dir, full)).replace(/\.json$/, "");
        let count;
        try {
          count = JSON.parse(readFileSync(full, "utf8").trim());
        } catch {
          console.error(`check-comment-norms: ledger entry ${source} is not valid JSON.`);
          process.exit(1);
        }
        if (!Number.isInteger(count) || count < 0) {
          console.error(`check-comment-norms: ledger entry ${source} is not a non-negative count.`);
          process.exit(1);
        }
        ledger[source] = count;
      }
    }
  };
  walkAllow(dir);
  return ledger;
}

function writeLedger(root, counts) {
  const dir = allowDir(root);
  mkdirSync(dir, { recursive: true });
  for (const file of Object.keys(counts).sort()) {
    const full = path.join(dir, ...`${file}.json`.split("/"));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, `${counts[file]}\n`);
  }
  const stale = [];
  const collect = (current) => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      if (statSync(full).isDirectory()) collect(full);
      else if (entry.endsWith(".json")) {
        const source = toPosix(path.relative(dir, full)).replace(/\.json$/, "");
        if (!(source in counts)) stale.push(full);
      }
    }
  };
  collect(dir);
  for (const file of stale) unlinkSync(file);
  pruneEmptyDirs(dir, dir);
}

function main(argv) {
  let root = DEFAULT_ROOT;
  let update = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
    else if (argv[i] === "--update") update = true;
  }
  const current = scan(root);
  const total = Object.values(current).reduce((sum, n) => sum + n, 0);

  if (update) {
    writeLedger(root, current);
    console.log(
      `check-comment-norms: ledger written, ${total} normative lines in ${Object.keys(current).length} files`,
    );
    return 0;
  }

  if (!existsSync(allowDir(root))) {
    console.error(
      "check-comment-norms: no ledger yet. Run `node scripts/checks/check-comment-norms.mjs --update` once, then commit it.",
    );
    return 1;
  }
  const baseline = readLedger(root);

  const growth = [];
  for (const [file, count] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (count > allowed) growth.push(`${file}: ${allowed} \u2192 ${count}`);
  }

  if (growth.length > 0) {
    console.error(
      `check-comment-norms: ${growth.length} file(s) gained normative comments.
A norm in code is a pattern the next edit copies. Move it to a lint rule,
a check script, or CONVENTIONS \u2014 then delete the comment:
`,
    );
    for (const entry of growth) console.error(`  ${entry}`);
    return 1;
  }

  const baselineTotal = Object.values(baseline).reduce((sum, n) => sum + n, 0);
  console.log(
    `check-comment-norms: ${total} normative comment lines (ledger ${baselineTotal}, ` +
      `${total <= baselineTotal ? "-" : "+"}${Math.abs(baselineTotal - total)}). ` +
      "Tighten with --update after deleting comments.",
  );
  return 0;
}

// Version-proof main check: import.meta.main is absent on Node versions
// without it, which would silently skip the gate. Compare argv[1] instead.
const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
