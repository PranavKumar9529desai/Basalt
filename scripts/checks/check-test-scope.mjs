#!/usr/bin/env node
/**
 * Test-scope ledger (testing.md §14.6, mechanical half).
 *
 * §14.6 says non-editor React DOM tests are not the default correctness
 * check, and tests must assert behaviour rather than mock wiring (§14.3).
 * Prose alone did not stop accumulation: the suite grew ~90 DOM-rendering
 * files and a long tail of files whose assertions mostly check that mocks
 * were called. This check makes the existing population a shrink-only
 * ledger, the same shape as check-comment-norms.mjs:
 *
 *   - a NEW file importing @testing-library/react fails unless it is
 *     added to the ledger deliberately (reproduced user-visible behaviour
 *     that no domain/editor seam can cover, per §14.6);
 *   - a NEW wiring-majority file (half or more of its expects are
 *     toHaveBeenCalled* assertions) fails — assert observable state
 *     through a fake instead of mock call counts;
 *   - a ledger entry whose file no longer triggers (converted or
 *     deleted) fails until the ledger is tightened, so the population
 *     can only shrink.
 *
 *   node scripts/checks/check-test-scope.mjs [--root <dir>]
 *   node scripts/checks/check-test-scope.mjs --update
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DIAGNOSTICS = {
  NEW_DOM_TEST: "TEST_SCOPE_NEW_DOM",
  NEW_WIRING_TEST: "TEST_SCOPE_NEW_WIRING",
  STALE_LEDGER: "TEST_SCOPE_STALE_LEDGER",
  NO_LEDGER: "TEST_SCOPE_NO_LEDGER",
};

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const ROOTS = ["apps", "packages"];
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-packages", "target", ".git"]);
const RTL_IMPORT = /@testing-library\/react/;
const EXPECT_CALL = /\bexpect\(/g;
const CALLED_ASSERTION = /toHaveBeenCalled(?:Times|With)?\b/g;
const MIN_EXPECTS_FOR_WIRING = 5;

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
    } else if (TEST_FILE.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Measure one test file's scope signals.
 * @returns {{ dom: boolean, wiringMajority: boolean }}
 */
function measure(content) {
  const expects = (content.match(EXPECT_CALL) ?? []).length;
  const called = (content.match(CALLED_ASSERTION) ?? []).length;
  return {
    dom: RTL_IMPORT.test(content),
    wiringMajority: expects >= MIN_EXPECTS_FOR_WIRING && called * 2 >= expects,
  };
}

/** @returns {{ dom: string[], wiring: string[] }} sorted ledger lists */
function scan(root) {
  const dom = [];
  const wiring = [];
  for (const relativeRoot of ROOTS) {
    const base = path.join(root, relativeRoot);
    for (const file of walk(base)) {
      const signals = measure(readFileSync(file, "utf8"));
      const relative = path
        .relative(root, file)
        .split(path.sep)
        .join("/");
      if (signals.dom) dom.push(relative);
      if (signals.wiringMajority) wiring.push(relative);
    }
  }
  dom.sort();
  wiring.sort();
  return { dom, wiring };
}

function main(argv) {
  let root = DEFAULT_ROOT;
  let update = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
    else if (argv[i] === "--update") update = true;
  }
  const baselinePath = path.join(root, "scripts/checks/test-scope.baseline.json");
  const current = scan(root);

  if (update) {
    mkdirSync(path.dirname(baselinePath), { recursive: true });
    writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
    console.log(
      `check-test-scope: ledger written, ${current.dom.length} dom file(s), ${current.wiring.length} wiring-majority file(s)`,
    );
    return 0;
  }

  if (!existsSync(baselinePath)) {
    console.error(
      `check-test-scope: ${DIAGNOSTICS.NO_LEDGER} no ledger yet. Run \`node scripts/checks/check-test-scope.mjs --update\` once, then commit it.`,
    );
    return 1;
  }
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const ledgerDom = new Set(baseline.dom ?? []);
  const ledgerWiring = new Set(baseline.wiring ?? []);
  const problems = [];

  for (const file of current.dom) {
    if (!ledgerDom.has(file))
      problems.push(
        `${DIAGNOSTICS.NEW_DOM_TEST} ${file} imports @testing-library/react and is not in the ledger. §14.6 allows a DOM test only for reproduced user-visible behaviour no domain/editor seam can cover; assert behaviour there, or move the logic to a pure module/store and test that instead.`,
      );
  }
  for (const file of current.wiring) {
    if (!ledgerWiring.has(file))
      problems.push(
        `${DIAGNOSTICS.NEW_WIRING_TEST} ${file} is wiring-majority (half or more of its expects assert mock calls). Assert observable state through a fake instead of toHaveBeenCalled counts.`,
      );
  }
  for (const file of ledgerDom) {
    if (!current.dom.includes(file))
      problems.push(
        `${DIAGNOSTICS.STALE_LEDGER} ${file} is in the dom ledger but no longer imports @testing-library/react (converted or deleted). Run \`node scripts/checks/check-test-scope.mjs --update\` to tighten the ledger.`,
      );
  }
  for (const file of ledgerWiring) {
    if (!current.wiring.includes(file))
      problems.push(
        `${DIAGNOSTICS.STALE_LEDGER} ${file} is in the wiring ledger but is no longer wiring-majority. Run \`node scripts/checks/check-test-scope.mjs --update\` to tighten the ledger.`,
      );
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-test-scope: ${problem}`);
    return 1;
  }
  console.log(
    `check-test-scope: ${current.dom.length} dom file(s), ${current.wiring.length} wiring-majority file(s), all ledgered`,
  );
  return 0;
}

// Version-proof main check: import.meta.main is absent on Node versions
// without it, which would silently skip the gate. Compare argv[1] instead.
const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));