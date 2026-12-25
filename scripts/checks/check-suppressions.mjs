#!/usr/bin/env node
/**
 * Suppression contract, runtime-layer file-level disable ban, and shrink-only
 * ratchet (ADR-0150, roadmap doc 05 G3).
 *
 * 1. Every `eslint-disable*` / `oxlint-disable*` comment must carry a reason
 *    after `--` (at least 10 characters after `-- `).
 * 2. File-level/block disables (without `-next-line` or `-line`) are banned
 *    in runtime layers unconditionally — even if listed in the ledger.
 * 3. Per-file and total suppression counts may never grow past the committed
 *    shrink-only ledger at `scripts/checks/suppressions.ledger.json`.
 *    Decreasing counts is free; run `--update` after removing suppressions
 *    to tighten the ledger.
 *
 * Generated files are exempt (a generator's output is not a decision).
 *
 *   node scripts/checks/check-suppressions.mjs [--root <dir>] [--update]
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const LEDGER_RELATIVE = "scripts/checks/suppressions.ledger.json";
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
/** Files a tool wrote; their suppressions are the tool's, not ours. */
const GENERATED = [
  /routeTree\.gen\.ts$/,
  /\.gen\.ts$/,
  /asset-formats\.generated\.ts$/,
  /settings-schema\.generated\.ts$/,
];

const DISABLE = /\b(?:eslint|oxlint)-disable(?:-next-line|-line)?\b/;
const FILE_LEVEL_DISABLE = /\b(?:eslint|oxlint)-disable(?!-next-line|-line)\b/;
const REASON = /--\s+\S.{9,}$/;

/** Runtime layers where file-level/block disables are strictly forbidden. */
const RUNTIME_LAYER_PREFIXES = [
  "packages/app-api/",
  "packages/platform/src/",
  "packages/icons/src/",
  "apps/desktop/src/main/",
  "apps/desktop/src/core/",
  "apps/desktop/src/preload/",
  "apps/desktop/src/renderer/app-shell/",
  "apps/desktop/src/renderer/shared/",
  "apps/desktop/src/renderer/features/workspace/core/",
  "apps/desktop/src/renderer/features/workspace/dnd/",
  "apps/desktop/src/renderer/features/workspace/persistence/",
];

const RUNTIME_LAYER_EXACT = new Set([
  "packages/utils/src/pure.ts",
  "packages/commands/src/pure.ts",
  "packages/keybindings/src/pure.ts",
  "apps/desktop/src/renderer/main.ts",
  "apps/desktop/src/renderer/main.tsx",
]);

const RUNTIME_FEATURE_ENTRY_RE =
  /^apps\/desktop\/src\/renderer\/features\/[^/]+\/runtime\.ts$/;

/** @param {string} relPosix */
export function isRuntimeLayerPath(relPosix) {
  if (RUNTIME_LAYER_EXACT.has(relPosix)) return true;
  if (RUNTIME_FEATURE_ENTRY_RE.test(relPosix)) return true;
  return RUNTIME_LAYER_PREFIXES.some((prefix) => relPosix.startsWith(prefix));
}

function toPosix(file) {
  return file.split(path.sep).join("/");
}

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
      !GENERATED.some((re) => re.test(toPosix(full)))
    ) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Scan a repo root for suppressions, missing reasons, and banned file-level
 * disables in runtime layers.
 * @param {string} root
 */
export function scanSuppressions(root) {
  /** @type {Record<string, number>} */
  const counts = {};
  /** @type {string[]} */
  const missingReasons = [];
  /** @type {string[]} */
  const fileLevelInRuntime = [];
  let total = 0;

  for (const relativeRoot of ROOTS) {
    for (const file of walk(path.join(root, relativeRoot))) {
      const rel = toPosix(path.relative(root, file));
      const inRuntime = isRuntimeLayerPath(rel);
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        if (!DISABLE.test(line)) return;
        total += 1;
        counts[rel] = (counts[rel] ?? 0) + 1;
        if (!REASON.test(line)) {
          missingReasons.push(`${rel}:${index + 1}  ${line.trim()}`);
        }
        if (inRuntime && FILE_LEVEL_DISABLE.test(line)) {
          fileLevelInRuntime.push(`${rel}:${index + 1}  ${line.trim()}`);
        }
      });
    }
  }

  /** @type {Record<string, number>} */
  const sortedCounts = {};
  for (const key of Object.keys(counts).sort()) {
    sortedCounts[key] = counts[key];
  }

  return { counts: sortedCounts, total, missingReasons, fileLevelInRuntime };
}

/** @param {string} root */
function readLedger(root) {
  const ledgerPath = path.join(root, LEDGER_RELATIVE);
  if (!existsSync(ledgerPath)) return null;
  const raw = JSON.parse(readFileSync(ledgerPath, "utf8"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${LEDGER_RELATIVE} must be a JSON object mapping file paths to counts`);
  }
  /** @type {Record<string, number>} */
  const ledger = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(`${LEDGER_RELATIVE}: entry ${key} must be a positive integer`);
    }
    ledger[toPosix(key)] = value;
  }
  return ledger;
}

/** @param {string} root @param {Record<string, number>} counts */
function writeLedger(root, counts) {
  const ledgerPath = path.join(root, LEDGER_RELATIVE);
  writeFileSync(ledgerPath, `${JSON.stringify(counts, null, 2)}\n`);
}

/**
 * Evaluate all suppression gates against a repo root.
 * @param {string} root
 */
export function checkSuppressions(root) {
  const scan = scanSuppressions(root);
  /** @type {string[]} */
  const growth = [];
  let ledgerMissing = false;
  let baselineTotal = 0;

  const ledger = readLedger(root);
  if (ledger === null) {
    ledgerMissing = true;
  } else {
    baselineTotal = Object.values(ledger).reduce((sum, n) => sum + n, 0);
    for (const [file, count] of Object.entries(scan.counts)) {
      const allowed = ledger[file] ?? 0;
      if (count > allowed) {
        growth.push(`${file}: ${allowed} -> ${count}`);
      }
    }
  }

  return {
    ...scan,
    ledgerMissing,
    baselineTotal,
    growth,
    totalGrew: ledger !== null && scan.total > baselineTotal,
    ok:
      scan.missingReasons.length === 0 &&
      scan.fileLevelInRuntime.length === 0 &&
      !ledgerMissing &&
      growth.length === 0 &&
      !(ledger !== null && scan.total > baselineTotal),
  };
}

function main(argv) {
  let root = DEFAULT_ROOT;
  let update = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") {
      const value = argv[++i];
      if (!value) {
        console.error("check-suppressions: --root needs a directory");
        return 2;
      }
      root = path.resolve(value);
    } else if (argv[i] === "--update") {
      update = true;
    }
  }

  if (update) {
    const scan = scanSuppressions(root);
    if (scan.missingReasons.length > 0 || scan.fileLevelInRuntime.length > 0) {
      if (scan.missingReasons.length > 0) {
        console.error(
          `check-suppressions: ${scan.missingReasons.length} suppression(s) lack a reason; refusing to update ledger:`,
        );
        for (const item of scan.missingReasons) console.error(`  ${item}`);
      }
      if (scan.fileLevelInRuntime.length > 0) {
        console.error(
          `check-suppressions: ${scan.fileLevelInRuntime.length} file-level disable(s) in runtime layers; refusing to update ledger:`,
        );
        for (const item of scan.fileLevelInRuntime) console.error(`  ${item}`);
      }
      return 1;
    }
    writeLedger(root, scan.counts);
    console.log(
      `check-suppressions: ledger written (${scan.total} suppressions across ${Object.keys(scan.counts).length} files)`,
    );
    return 0;
  }

  let result;
  try {
    result = checkSuppressions(root);
  } catch (error) {
    console.error(`check-suppressions: ${error.message}`);
    return 1;
  }

  if (!result.ok) {
    if (result.missingReasons.length > 0) {
      console.error(
        `check-suppressions: ${result.missingReasons.length} of ${result.total} suppressions have no reason.\n` +
          "Add `-- <why this rule does not apply here>` to each line:\n",
      );
      for (const violation of result.missingReasons) {
        console.error(`  ${violation}`);
      }
    }
    if (result.fileLevelInRuntime.length > 0) {
      console.error(
        `check-suppressions: ${result.fileLevelInRuntime.length} file-level disable(s) banned in runtime layers.\n` +
          "Fix the underlying violation or use a reasoned line-scoped disable only when strictly required:\n",
      );
      for (const violation of result.fileLevelInRuntime) {
        console.error(`  ${violation}`);
      }
    }
    if (result.ledgerMissing) {
      console.error(
        `check-suppressions: missing ${LEDGER_RELATIVE}. Run \`node scripts/checks/check-suppressions.mjs --update\` once, then commit it.`,
      );
    }
    if (result.growth.length > 0 || result.totalGrew) {
      console.error(
        `check-suppressions: suppression ratchet exceeded (current ${result.total}, ledger ${result.baselineTotal}).\n` +
          "Remove the new suppression instead of growing the ledger:\n",
      );
      for (const entry of result.growth) {
        console.error(`  ${entry}`);
      }
    }
    return 1;
  }

  const delta = result.total - result.baselineTotal;
  const suffix =
    delta < 0
      ? ` (ledger ${result.baselineTotal}, ${delta}; tighten with --update)`
      : ` (ledger ${result.baselineTotal})`;
  console.log(
    `check-suppressions: ${result.total} suppressions${suffix}, all carry a reason, 0 file-level disables in runtime layers`,
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
