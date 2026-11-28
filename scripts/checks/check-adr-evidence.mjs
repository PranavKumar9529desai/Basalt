#!/usr/bin/env node
/**
 * Accepted-ADR evidence gate.
 *
 * An ADR that declares cost claims (`- Cost claims: yes`) stays `proposed`
 * until its evidence is committed. Acceptance additionally requires a
 * `- Verification archive:` line pointing at a folder in `docs/benchmarks/`
 * that exists in the tree. A proposed ADR may carry cost claims without an
 * archive — that is the normal state while a probe is pending.
 *
 * The status rule is documented as ADR guidance in `docs/adr/README.md`. This
 * is its mechanical form, wired into `bun run lint` beside the context-doc
 * budget check. A fixture root can be supplied with `--root <dir>`.
 *
 *   node scripts/checks/check-adr-evidence.mjs
 *   node scripts/checks/check-adr-evidence.mjs --root /tmp/adr-fixture
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");
const ADR_DIR = "docs/adr";
const ARCHIVE_PREFIX = "docs/benchmarks/";

const STATUS = /^[-*]\s+Status:\s*([A-Za-z]+)/im;
const COST_CLAIMS = /^[-*]\s+Cost claims:\s*(.*)$/im;
const ARCHIVE = /^[-*]\s+Verification archive:\s*(\S+)\s*$/im;
const INDEX_FILE = /^(?:README|index)\.md$/i;

/** @param {string[]} argv */
function cliRoot(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root" || !argv[i + 1]) {
      throw new Error("usage: check-adr-evidence.mjs [--root <dir>]");
    }
    root = path.resolve(argv[i + 1]);
    i += 1;
  }
  return root;
}

/** @param {string} dir @returns {string[]} */
function markdownFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...markdownFiles(full));
    } else if (
      entry.isFile() &&
      entry.name.endsWith(".md") &&
      !INDEX_FILE.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

/** @param {string} root @returns {string[]} */
function problems(root) {
  const found = [];
  for (const file of markdownFiles(path.join(root, ADR_DIR))) {
    const text = readFileSync(file, "utf8");
    if (STATUS.exec(text)?.[1]?.toLowerCase() !== "accepted") continue;

    const claims = COST_CLAIMS.exec(text)?.[1]?.trim().toLowerCase();
    if (!claims || claims === "no") continue;

    const relative = path.relative(root, file).split(path.sep).join("/");
    const archive = ARCHIVE.exec(text)?.[1];
    if (!archive) {
      found.push(
        `  ${relative}: accepted ADR with cost claims has no verification archive reference`,
      );
    } else {
      const full = path.resolve(root, archive);
      if (
        !archive.startsWith(ARCHIVE_PREFIX) ||
        !full.startsWith(path.resolve(root, ARCHIVE_PREFIX) + path.sep)
      ) {
        found.push(
          `  ${relative}: verification archive reference ${archive} is not a ${ARCHIVE_PREFIX}<folder>/ path`,
        );
      } else if (!existsSync(full) || !statSync(full).isDirectory()) {
        found.push(
          `  ${relative}: verification archive reference ${archive} does not exist`,
        );
      }
    }
  }
  return found;
}

const found = problems(cliRoot(process.argv.slice(2)));
if (found.length > 0) {
  console.error("ADR evidence:\n" + found.join("\n"));
  process.exit(1);
}
