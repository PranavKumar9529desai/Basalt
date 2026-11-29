#!/usr/bin/env node
/**
 * Test-command contract consistency gate.
 *
 * The shared contract lives in `test-command.ts` and the root `package.json`
 * scripts: each named script delegates to one form of the command. This check
 * reads that contract once (from the manifest's script bodies) and asserts that
 * the three surfaces which name a command have not drifted from it:
 *
 *   - CI names a full-form command;
 *   - the pre-push hook names the affected-form command;
 *   - steering pointers qualify every full-form command they mention.
 *
 * Each kind of drift has its own stable diagnostic identifier. No wording,
 * timing or wiring is asserted. A fixture root can be supplied with
 * `--root <dir>`; surfaces missing from that root are skipped.
 *
 *   node scripts/checks/check-test-command-contract.mjs
 *   node scripts/checks/check-test-command-contract.mjs --root /tmp/contract-fixture
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

export const DIAGNOSTICS = {
  CI_COMMAND: "CI_COMMAND_DRIFT",
  HOOK_COMMAND: "HOOK_COMMAND_DRIFT",
  STEERING_FULL_SUITE: "STEERING_FULL_SUITE_UNQUALIFIED",
};

const MANIFEST = "package.json";
const CI_FILE = ".github/workflows/ci.yml";
const HOOK_FILE = ".githooks/pre-push";

/** Steering files that carry a verification pointer, not historical reports. */
const STEERING_FILES = [
  "AGENTS.md",
  "README.md",
  "docs/conventions/testing.md",
  ".agents/skills/code-review/SKILL.md",
  ".agents/skills/implementation-end-to-end/SKILL.md",
];

/** A full-form command is qualified when its line names one of these branches. */
const QUALIFIERS = [
  "CI-owned",
  "in CI",
  "CI uses",
  "--opt-in",
  "BASALT_FULL_SUITE_OPT_IN",
  "orchestrator",
];

/** @param {string[]} argv */
function cliRoot(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== "--root" || !argv[i + 1]) {
      throw new Error("usage: check-test-command-contract.mjs [--root <dir>]");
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

/** @param {string} root @param {string} file */
function readText(root, file) {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, "utf8") : null;
}

/**
 * Derive script names by form from the manifest, the one place a rename happens.
 * A script body such as `bun test-command.ts affected` declares its form; the
 * check never hardcodes a command name.
 *
 * @param {string} root
 * @returns {Map<string, string[]> | null}
 */
function scriptsByForm(root) {
  const text = readText(root, MANIFEST);
  if (text === null) return null;
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return null;
  }
  const scripts = manifest && typeof manifest === "object" ? manifest.scripts : null;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return null;

  /** @type {Map<string, string[]>} */
  const byForm = new Map();
  for (const [name, body] of Object.entries(scripts)) {
    if (typeof body !== "string") continue;
    const form = /test-command\.ts\s+([a-z]+)/i.exec(body)?.[1]?.toLowerCase();
    if (!form) continue;
    const names = byForm.get(form) ?? [];
    names.push(name);
    byForm.set(form, names);
  }
  return byForm;
}

/**
 * Named test commands invoked through `bun run` in a surface. Other commands
 * (lint, typecheck, install) are deliberately ignored.
 *
 * @param {string} text
 * @returns {string[]}
 */
function invokedTestCommands(text) {
  const found = [];
  const pattern = /\bbun\s+run\s+([A-Za-z0-9:_-]+)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const name = match[1] ?? "";
    if (/^test(?::|$)/.test(name)) found.push(name);
  }
  return found;
}

/**
 * Steering text to scan: the authoritative verification section in the testing
 * convention is scoped to §14.0 so historical workflow notes are not pointers.
 *
 * @param {string} root
 * @returns {{ file: string, text: string }[]}
 */
function steeringTexts(root) {
  /** @type {{ file: string, text: string }[]} */
  const out = [];
  for (const file of STEERING_FILES) {
    const text = readText(root, file);
    if (text === null) continue;
    if (file === "docs/conventions/testing.md") {
      const start = text.search(/^### 14\.0\b/m);
      if (start < 0) continue;
      const section = text.slice(start);
      const next = section.search(/^### 14\.1\b/m);
      out.push({ file, text: next < 0 ? section : section.slice(0, next) });
    } else {
      out.push({ file, text });
    }
  }
  return out;
}

/** @param {string} root @returns {string[]} */
function problems(root) {
  const found = [];
  const byForm = scriptsByForm(root);
  if (byForm === null) {
    found.push(`  ${MANIFEST}: no test-command contract scripts`);
    return found;
  }
  const fullScripts = byForm.get("full") ?? [];
  const affectedScripts = byForm.get("affected") ?? [];

  const ci = readText(root, CI_FILE);
  if (ci !== null) {
    const invoked = invokedTestCommands(ci);
    if (!invoked.some((name) => fullScripts.includes(name))) {
      found.push(
        `  ${CI_FILE}: ${DIAGNOSTICS.CI_COMMAND} CI must name a full-form test command`,
      );
    }
  }

  const hook = readText(root, HOOK_FILE);
  if (hook !== null) {
    const invoked = invokedTestCommands(hook);
    if (!invoked.some((name) => affectedScripts.includes(name))) {
      found.push(
        `  ${HOOK_FILE}: ${DIAGNOSTICS.HOOK_COMMAND} hook must name the affected-form test command`,
      );
    }
  }

  for (const { file, text } of steeringTexts(root)) {
    for (const line of text.split("\n")) {
      const names = fullScripts.filter((name) =>
        new RegExp(`\\bbun\\s+run\\s+${escapeRegExp(name)}(?![\\w:-])`).test(line),
      );
      if (names.length > 0 && !QUALIFIERS.some((word) => line.includes(word))) {
        found.push(
          `  ${file}: ${DIAGNOSTICS.STEERING_FULL_SUITE} full-suite pointer needs a branch qualifier`,
        );
      }
    }
  }

  return found;
}

const root = cliRoot(process.argv.slice(2));
const found = problems(root);
if (found.length > 0) {
  console.error("Test-command contract:\n" + found.join("\n"));
  process.exit(1);
}
