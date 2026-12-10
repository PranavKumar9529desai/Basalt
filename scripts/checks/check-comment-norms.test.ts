import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-comment-norms.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "comment-norms-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function writeFixture(root: string, relative: string, content: string) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function entryPath(root: string, relative: string) {
  return join(root, "scripts/checks/comment-norms.allow", `${relative}.json`);
}

function writeLedger(root: string, ledger: Record<string, number>) {
  for (const [file, count] of Object.entries(ledger)) {
    writeFixture(root, join("scripts/checks/comment-norms.allow", `${file}.json`), `${count}\n`);
  }
  if (Object.keys(ledger).length === 0) {
    mkdirSync(join(root, "scripts/checks/comment-norms.allow"), { recursive: true });
  }
}

function run(root: string, extra: string[] = []) {
  return spawnSync("node", [SCRIPT, "--root", root, ...extra], {
    encoding: "utf8",
  });
}

const NORMATIVE_1 = "// this must attach inside pointerdown or the first move drops\nexport const a = 1;\n";
const NORMATIVE_2 = "// this must attach inside pointerdown\n// that step must run before the flush\nexport const a = 1;\n";
const CLEAN = "// a plain note about local state\nexport const a = 1;\n";

describe("check-comment-norms", () => {
  it("passes when counts are within the per-entry ledger", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.ts", NORMATIVE_1);
    writeLedger(root, { "apps/desktop/src/a.ts": 1 });
    const result = run(root);
    expect(result.status, result.stderr).toBe(0);
  });

  it("passes when a file drops below its ledgered count", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.ts", NORMATIVE_1);
    writeLedger(root, { "apps/desktop/src/a.ts": 3 });
    const result = run(root);
    expect(result.status, result.stderr).toBe(0);
  });

  it("fails when a file gains a normative line beyond its entry", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.ts", NORMATIVE_2);
    writeLedger(root, { "apps/desktop/src/a.ts": 1 });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("apps/desktop/src/a.ts");
    expect(result.stderr).toContain("1 \u2192 2");
  });

  it("fails when a normative file has no entry", () => {
    const root = freshRoot();
    writeFixture(root, "packages/ui/src/a.ts", NORMATIVE_1);
    writeLedger(root, {});
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("packages/ui/src/a.ts");
  });

  it("--update writes per-entry files from the fixture tree", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.ts", NORMATIVE_2);
    writeFixture(root, "apps/desktop/src/b.ts", CLEAN);
    const result = run(root, ["--update"]);
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(entryPath(root, "apps/desktop/src/a.ts"), "utf8")).toBe("2\n");
    expect(existsSync(entryPath(root, "apps/desktop/src/b.ts"))).toBe(false);
    const again = run(root);
    expect(again.status, again.stderr).toBe(0);
  });

  it("--update removes entry files for files that no longer carry normative lines", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.ts", CLEAN);
    writeLedger(root, { "apps/desktop/src/a.ts": 2 });
    const result = run(root, ["--update"]);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(entryPath(root, "apps/desktop/src/a.ts"))).toBe(false);
    const again = run(root);
    expect(again.status, again.stderr).toBe(0);
  });
});
