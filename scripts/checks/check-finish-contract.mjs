#!/usr/bin/env node
/**
 * Delegated-implementer finish contract gate.
 *
 * The standing contract lives in `AGENTS.md` — that is its single source of
 * truth. This script never carries a second copy of the contract: it reads the
 * delimited block from the steering file, derives the required report-field
 * names from the block's own `Report fields:` declaration, and asserts only
 * structural anchors (one template line per field, and the no-live-command
 * rule). Removing any of the four fields or the no-live-command rule from the
 * steering file therefore fails `bun run lint`.
 *
 * A fixture root can be supplied with `--root <dir>`.
 *
 *   node scripts/checks/check-finish-contract.mjs
 *   node scripts/checks/check-finish-contract.mjs --root /tmp/contract-fixture
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const STEERING_FILE = "docs/agents/implementer-contract.md";
const START = "<!-- finish-contract:start -->";
const END = "<!-- finish-contract:end -->";
const NO_LIVE_PHRASE = "never end a turn while a command is still running";

/** @param {string[]} argv */
function cliRoot(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root" || !argv[i + 1]) {
      throw new Error("usage: check-finish-contract.mjs [--root <dir>]");
    }
    root = path.resolve(argv[i + 1]);
    i += 1;
  }
  return root;
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * @param {string} root
 * @returns {string[]}
 */
function problems(root) {
  const full = path.join(root, STEERING_FILE);
  const text = readFileSync(full, "utf8");
  const from = text.indexOf(START);
  const to = text.indexOf(END);

  if (from < 0 || to < 0 || to <= from) {
    return [
      `  ${STEERING_FILE}: finish contract block is missing or malformed (expected ${START} … ${END})`,
    ];
  }

  const block = text.slice(from + START.length, to);
  const found = [];

  // Field names come from the contract itself, not from a copy in this file.
  const declaration = /^Report fields:\s*(.+)$/m.exec(block)?.[1];
  if (!declaration) {
    found.push(`  ${STEERING_FILE}: finish contract has no 'Report fields:' declaration`);
  } else {
    const fields = declaration
      .split(",")
      .map((field) => field.trim().replace(/[.;:]\s*$/, ""))
      .filter(Boolean);
    if (fields.length !== 4) {
      found.push(
        `  ${STEERING_FILE}: 'Report fields:' declares ${fields.length} fields, expected exactly four`,
      );
    }
    for (const field of fields) {
      if (!new RegExp(`^${escapeRegExp(field)}:\\s*\\S`, "m").test(block)) {
        found.push(
          `  ${STEERING_FILE}: report field '${field}' is declared but has no template line`,
        );
      }
    }
  }

  // The no-live-command rule is anchored by its label plus a short phrase; the
  // full rule text remains only in the steering file.
  const noLive = /^No live command:\s*(.*)$/m.exec(block)?.[1];
  if (!noLive || !noLive.includes(NO_LIVE_PHRASE)) {
    found.push(
      `  ${STEERING_FILE}: finish contract is missing the no-live-command rule (${NO_LIVE_PHRASE})`,
    );
  }

  return found;
}

/** @param {string} root @param {string[]} found */
function checkSurfaces(root, found) {
  const read = (file) =>
    existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : null;
  const requireText = (file, needle) => {
    const text = read(file);
    if (text === null) found.push(`  ${file}: missing`);
    else if (!text.includes(needle)) found.push(`  ${file}: missing guardrail anchor "${needle}"`);
  };
  const forbidPattern = (file, pattern) => {
    const text = read(file);
    if (text !== null && pattern.test(text)) found.push(`  ${file}: must not match ${pattern}`);
  };

  requireText(".agents/skills/to-tickets/SKILL.md", "**Owned (writable):**");
  requireText(".agents/skills/to-tickets/SKILL.md", "./AGENTS.md");
  requireText(".agents/skills/implementation-end-to-end/SKILL.md", "**Verification budget.**");
  requireText(".agents/skills/implementation-end-to-end/SKILL.md", "**Watchdog lifecycle.**");
  requireText(".agents/skills/implementation-end-to-end/SKILL.md", "**Merge gate.**");
  requireText(".agents/skills/code-review/SKILL.md", "not run by design");
  requireText(".githooks/pre-push", "bun install --frozen-lockfile");
  forbidPattern(".githooks/pre-push", /bun run test(?!:)/);
  requireText(".github/workflows/ci.yml", "bun run test:full");
}

const root = cliRoot(process.argv.slice(2));
const found = problems(root);
checkSurfaces(root, found);
if (found.length > 0) {
  console.error("Finish contract:\n" + found.join("\n"));
  process.exit(1);
}
