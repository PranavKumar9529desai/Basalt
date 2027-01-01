#!/usr/bin/env node
/**
 * Standalone opt-in owned-path gate.
 *
 * Compares the paths reported by `git diff --name-only` against an explicit
 * allowlist supplied with repeated `--allow <path>` flags or the `OWNED_PATHS`
 * environment variable. Paths are exact matches unless they end with `/` or
 * `/**` (directory prefix). This gate is not part of the default lint chain:
 * callers opt in when a task or delegated implementer owns a fixed path set.
 *
 *   node scripts/checks/check-owned-paths.mjs --allow package.json --allow scripts/
 *   OWNED_PATHS="package.json
 *   scripts/checks/" node scripts/checks/check-owned-paths.mjs --base main...
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(import.meta.dirname, "../..");

/** Normalize a repo-relative path emitted by git or passed on the CLI. */
export function normalizeRepoPath(value) {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
}

/** Split a raw allowlist blob (env var or flag) into normalized entries. */
export function parseAllowlist(raw) {
  if (!raw) return [];
  return raw
    .split(/[\n,]+/)
    .map(normalizeRepoPath)
    .filter(Boolean);
}

/** True when a repo-relative path falls inside one allowlist entry. */
export function isAllowedPath(file, allowlist) {
  const normalized = normalizeRepoPath(file);
  for (const rawEntry of allowlist) {
    const entry = normalizeRepoPath(rawEntry);
    if (!entry) continue;
    if (entry.endsWith("/**")) {
      const prefix = entry.slice(0, -3).replace(/\/$/, "");
      if (normalized === prefix || normalized.startsWith(`${prefix}/`))
        return true;
    } else if (entry.endsWith("/")) {
      if (normalized.startsWith(entry)) return true;
    } else if (normalized === entry) {
      return true;
    }
  }
  return false;
}

/** Return the changed paths that fall outside the allowlist. */
export function disallowedPaths(changedPaths, allowlist) {
  return changedPaths
    .map(normalizeRepoPath)
    .filter(Boolean)
    .filter((file) => !isAllowedPath(file, allowlist));
}

/** Read changed path names from git. */
export function gitChangedPaths(root, options = {}) {
  const lines = (text) =>
    text.split("\n").map(normalizeRepoPath).filter(Boolean);
  const untracked =
    !options.staged && !options.base
      ? lines(
          execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
            cwd: root,
            encoding: "utf8",
          }),
        )
      : [];
  const args = ["diff", "--name-only"];
  if (options.staged) {
    args.push("--cached");
  } else if (options.base) {
    args.push(options.base);
  } else {
    args.push("HEAD");
  }
  let diffed;
  try {
    diffed = lines(execFileSync("git", args, { cwd: root, encoding: "utf8" }));
  } catch (error) {
    if (!options.staged && !options.base) {
      diffed = lines(
        execFileSync("git", ["diff", "--name-only", "--cached"], {
          cwd: root,
          encoding: "utf8",
        }),
      );
    } else {
      throw error;
    }
  }
  return [...new Set([...diffed, ...untracked])].sort();
}

function parseArgs(argv) {
  const options = {
    root: DEFAULT_ROOT,
    base: undefined,
    staged: false,
    allow: [...parseAllowlist(process.env.OWNED_PATHS)],
  };
  function pushAllow(raw) {
    options.allow.push(...parseAllowlist(raw));
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error("--root needs a directory");
      options.root = path.resolve(value);
      i += 1;
    } else if (arg.startsWith("--root=")) {
      options.root = path.resolve(arg.slice("--root=".length));
    } else if (arg === "--base") {
      const value = argv[i + 1];
      if (value === undefined)
        throw new Error("--base needs a git revision/range");
      options.base = value;
      i += 1;
    } else if (arg.startsWith("--base=")) {
      options.base = arg.slice("--base=".length);
    } else if (arg === "--staged") {
      options.staged = true;
    } else if (arg === "--allow") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error("--allow needs a path pattern");
      pushAllow(value);
      i += 1;
    } else if (arg.startsWith("--allow=")) {
      pushAllow(arg.slice("--allow=".length));
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(
      `check-owned-paths: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 2;
  }
  let changed;
  try {
    changed = gitChangedPaths(options.root, {
      base: options.base,
      staged: options.staged,
    });
  } catch (error) {
    console.error(
      `check-owned-paths: git diff failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 2;
  }
  if (changed.length === 0) {
    console.log("check-owned-paths: OK (no changed paths)");
    return 0;
  }
  if (options.allow.length === 0) {
    console.error(
      "check-owned-paths: no allowlist supplied; pass --allow <path> or set OWNED_PATHS",
    );
    return 2;
  }
  const violations = disallowedPaths(changed, options.allow);
  if (violations.length > 0) {
    for (const file of violations) {
      console.error(
        `OWNED_PATHS_VIOLATION: ${file} is outside the owned-path allowlist`,
      );
    }
    return 1;
  }
  console.log(
    `check-owned-paths: OK (${changed.length} changed path(s) within allowlist)`,
  );
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(main(process.argv.slice(2)));
