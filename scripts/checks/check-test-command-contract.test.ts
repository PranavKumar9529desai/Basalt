import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-test-command-contract.mjs");

const CI_DRIFT = "CI_COMMAND_DRIFT";
const HOOK_DRIFT = "HOOK_COMMAND_DRIFT";
const STEERING_DRIFT = "STEERING_FULL_SUITE_UNQUALIFIED";
const AFFECTED_DRIFT = "STEERING_AFFECTED_SELECTION_DRIFT";

const dirs: string[] = [];
const freshRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "test-command-contract-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

interface FixtureOptions {
  readonly ciCommand?: string;
  readonly hookCommand?: string;
  readonly steeringFullLine?: string;
  readonly testingAffectedSection?: string;
}

const COMPLIANT_AFFECTED_SECTION =
  "Impact selection: a changed suite selects itself; a changed source selects colocated suites and suites whose import graph reaches it. Rust changes map to the owning crate and its direct dependents. New branches diff merge-base; renames resolve to the new path and deletions stay deleted. Zero impact: NO_IMPACTED_SUITES succeeds explicitly; UNMAPPED_SOURCE_FILE fails naming the path.";

/** A minimal tree whose command names come from the manifest, as in the repo. */
function writeFixture(root: string, options: FixtureOptions = {}): void {
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        scripts: {
          test: "bun test-command.ts full",
          "test:full": "bun test-command.ts full",
          "test:bounded": "bun test-command.ts bounded",
          "test:affected": "bun test-command.ts affected",
          "test:project": "bun test-command.ts project",
        },
      },
      null,
      2,
    )}\n`,
  );

  const ci = join(root, ".github/workflows/ci.yml");
  mkdirSync(dirname(ci), { recursive: true });
  writeFileSync(
    ci,
    `name: CI\njobs:\n  check:\n    steps:\n      - name: Test\n        run: ${options.ciCommand ?? "bun run test:full"}\n`,
  );

  const hook = join(root, ".githooks/pre-push");
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(
    hook,
    `#!/usr/bin/env bash\nbun install --frozen-lockfile\nbun run lint\n(cd apps/desktop && bun run typecheck)\nbun run ${options.hookCommand ?? "test:affected"}\n`,
  );

  const testing = join(root, "docs/conventions/testing.md");
  mkdirSync(dirname(testing), { recursive: true });
  writeFileSync(
    testing,
    [
      "# Testing",
      "",
      "### 14.0 Verification branches",
      "",
      options.testingAffectedSection ?? COMPLIANT_AFFECTED_SECTION,
      "",
      "### 14.1 Placement",
      "",
    ].join("\n"),
  );

  writeFileSync(
    join(root, "AGENTS.md"),
    [
      "# Fixture steering",
      "",
      "bun run test:bounded -- <paths>",
      "bun run test:affected",
      "bun run test:project -- <area>",
      options.steeringFullLine ??
        "bun run test   # CI-owned full suite (all projects); opt-in outside CI",
      "",
    ].join("\n"),
  );
}

function run(root?: string) {
  return spawnSync(process.execPath, root ? [SCRIPT, "--root", root] : [SCRIPT], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

const ALL_DIAGNOSTICS = [CI_DRIFT, HOOK_DRIFT, STEERING_DRIFT, AFFECTED_DRIFT];

function expectOnlyDiagnostic(result: ReturnType<typeof run>, identifier: string): void {
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(identifier);
  for (const other of ALL_DIAGNOSTICS) {
    if (other !== identifier) expect(result.stderr).not.toContain(other);
  }
}

describe("test-command contract consistency gate", () => {
  it("passes a compliant tree with a zero exit status", () => {
    const root = freshRoot();
    writeFixture(root);

    expect(run(root).status).toBe(0);
  });

  it("emits a distinct diagnostic for a renamed CI command", () => {
    const root = freshRoot();
    writeFixture(root, { ciCommand: "bun run test:bounded" });

    expectOnlyDiagnostic(run(root), CI_DRIFT);
  });

  it("emits a distinct diagnostic for a renamed hook command", () => {
    const root = freshRoot();
    writeFixture(root, { hookCommand: "test:project" });

    expectOnlyDiagnostic(run(root), HOOK_DRIFT);
  });

  it("emits a distinct diagnostic for an unqualified full-suite steering pointer", () => {
    const root = freshRoot();
    writeFixture(root, { steeringFullLine: "bun run test" });

    expectOnlyDiagnostic(run(root), STEERING_DRIFT);
  });

  it("emits a distinct diagnostic for a legacy changed-files affected description", () => {
    const root = freshRoot();
    writeFixture(root, {
      testingAffectedSection:
        "bun run test:affected selects changed files from the pre-push range",
    });

    expectOnlyDiagnostic(run(root), AFFECTED_DRIFT);
  });

  it("emits a distinct diagnostic when a zero-impact case is dropped", () => {
    const root = freshRoot();
    writeFixture(root, {
      testingAffectedSection: COMPLIANT_AFFECTED_SECTION.replace(
        "UNMAPPED_SOURCE_FILE fails naming the path",
        "unmapped sources fail naming the path",
      ),
    });

    expectOnlyDiagnostic(run(root), AFFECTED_DRIFT);
    expect(run(root).stderr).toContain("unmapped_source_file");
  });

  it("passes on the repository's own contract surfaces", () => {
    expect(run().status).toBe(0);
  });
});
