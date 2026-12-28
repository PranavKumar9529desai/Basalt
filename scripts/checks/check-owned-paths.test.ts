import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  disallowedPaths,
  isAllowedPath,
  normalizeRepoPath,
  parseAllowlist,
} from "./check-owned-paths.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-owned-paths.mjs");
const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function git(cwd: string, args: string[]) {
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "owned-paths-"));
  dirs.push(dir);
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "test@example.com"]);
  git(dir, ["config", "user.name", "Test"]);
  writeFileSync(join(dir, "base.txt"), "base\n");
  git(dir, ["add", "base.txt"]);
  git(dir, ["commit", "-q", "-m", "chore(test): base"]);
  return dir;
}

function run(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [SCRIPT, "--root", cwd, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

describe("check-owned-paths helpers", () => {
  it("normalizes paths and parses repeated or newline-separated allowlist entries", () => {
    expect(normalizeRepoPath("./scripts\\checks\\a.mjs")).toBe(
      "scripts/checks/a.mjs",
    );
    expect(parseAllowlist("package.json, scripts/\n.github/**")).toEqual([
      "package.json",
      "scripts/",
      ".github/**",
    ]);
  });

  it("matches exact paths and directory prefixes", () => {
    const allow = parseAllowlist("package.json, scripts/, .github/**");
    expect(isAllowedPath("package.json", allow)).toBe(true);
    expect(isAllowedPath("scripts/checks/a.mjs", allow)).toBe(true);
    expect(isAllowedPath(".github/workflows/ci.yml", allow)).toBe(true);
    expect(isAllowedPath("README.md", allow)).toBe(false);
    expect(disallowedPaths(["package.json", "README.md"], allow)).toEqual([
      "README.md",
    ]);
  });
});

describe("check-owned-paths CLI", () => {
  it("passes when changed paths stay inside --allow entries", () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "owned.md"), "owned\n");
    const result = run(repo, ["--allow", "owned.md"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("check-owned-paths: OK");
  });

  it("fails naming disallowed changed paths", () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "owned.md"), "owned\n");
    writeFileSync(join(repo, "outside.md"), "outside\n");
    const result = run(repo, ["--allow", "owned.md"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("OWNED_PATHS_VIOLATION");
    expect(result.stderr).toContain("outside.md");
  });

  it("reads the allowlist from OWNED_PATHS and supports --staged", () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "owned.md"), "owned\n");
    git(repo, ["add", "owned.md"]);
    const result = run(repo, ["--staged"], { OWNED_PATHS: "owned.md\n" });
    expect(result.status).toBe(0);
  });

  it("fails closed when changed paths exist but no allowlist was supplied", () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "owned.md"), "owned\n");
    const result = run(repo, [], { OWNED_PATHS: "" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("no allowlist");
  });
});
