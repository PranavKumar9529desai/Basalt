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
 * The fix is not fewer words in general — it is fewer *norms* in code. A norm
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
 *   node scripts/checks/check-comment-norms.mjs
 *   node scripts/checks/check-comment-norms.mjs --update
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const BASELINE = path.join(root, "scripts/checks/comment-norms.baseline.json");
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
/** `shortcut:` / `ponytail:` markers name their own limit — a decision, not drift. */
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
function scan() {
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

const current = scan();
const total = Object.values(current).reduce((sum, n) => sum + n, 0);

if (process.argv.includes("--update")) {
  const sorted = Object.fromEntries(
    Object.entries(current).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(
    `check-comment-norms: ledger written, ${total} normative lines in ${Object.keys(sorted).length} files`,
  );
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
} catch {
  console.error(
    "check-comment-norms: no ledger yet. Run `node scripts/checks/check-comment-norms.mjs --update` once, then commit it.",
  );
  process.exit(1);
}

const growth = [];
for (const [file, count] of Object.entries(current)) {
  const allowed = baseline[file] ?? 0;
  if (count > allowed) growth.push(`${file}: ${allowed} → ${count}`);
}

if (growth.length > 0) {
  console.error(
    `check-comment-norms: ${growth.length} file(s) gained normative comments.
A norm in code is a pattern the next edit copies. Move it to a lint rule,
a check script, or CONVENTIONS — then delete the comment:
`,
  );
  for (const entry of growth) console.error(`  ${entry}`);
  process.exit(1);
}

const baselineTotal = Object.values(baseline).reduce((sum, n) => sum + n, 0);
console.log(
  `check-comment-norms: ${total} normative comment lines (ledger ${baselineTotal}, ` +
    `${total <= baselineTotal ? "-" : "+"}${Math.abs(baselineTotal - total)}). ` +
    "Tighten with --update after deleting comments.",
);
