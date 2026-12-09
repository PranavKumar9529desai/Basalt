import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-test-scope.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "test-scope-"));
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

function writeLedger(root: string, ledger: { dom: string[]; wiring: string[] }) {
  const full = join(root, "scripts/checks/test-scope.baseline.json");
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(ledger, null, 2)}\n`);
}

function run(root: string, extra: string[] = []) {
  return spawnSync("node", [SCRIPT, "--root", root, ...extra], {
    encoding: "utf8",
  });
}

const DOM_TS = [
  'import { render } from "@testing-library/react";',
  'import { describe, expect, it } from "vitest";',
  'describe("x", () => { it("renders", () => { render(null); expect(1).toBe(1); }); });',
].join("\n");

const WIRING_MAJORITY = [
  'import { describe, expect, it, vi } from "vitest";',
  "const fn = vi.fn();",
  'describe("x", () => { it("calls", () => { fn(); fn(); fn(); expect(fn).toHaveBeenCalledTimes(3); expect(fn).toHaveBeenCalled(); expect(fn).toHaveBeenCalledWith(1); expect(fn).toHaveBeenCalledWith(2); expect(fn).toHaveBeenCalledWith(3); }); });',
].join("\n");

const PURE = [
  'import { describe, expect, it } from "vitest";',
  'describe("x", () => { it("adds", () => { expect(1 + 1).toBe(2); }); });',
].join("\n");

describe("check-test-scope", () => {
  it("passes when every triggering file is ledgered", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", DOM_TS);
    writeFixture(root, "apps/desktop/src/b.test.ts", WIRING_MAJORITY);
    writeLedger(root, {
      dom: ["apps/desktop/src/a.test.ts"],
      wiring: ["apps/desktop/src/b.test.ts"],
    });
    const result = run(root);
    expect(result.status, result.stderr).toBe(0);
  });

  it("catches a new .test.ts DOM file (not only .tsx)", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", DOM_TS);
    writeLedger(root, { dom: [], wiring: [] });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("TEST_SCOPE_NEW_DOM");
    expect(result.stderr).toContain("apps/desktop/src/a.test.ts");
  });

  it("catches a new wiring-majority file", () => {
    const root = freshRoot();
    writeFixture(root, "packages/utils/src/b.test.ts", WIRING_MAJORITY);
    writeLedger(root, { dom: [], wiring: [] });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("TEST_SCOPE_NEW_WIRING");
  });

  it("fails on stale ledger entries until tightened", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", PURE);
    writeLedger(root, { dom: ["apps/desktop/src/a.test.ts"], wiring: [] });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("TEST_SCOPE_STALE_LEDGER");
  });

  it("--update writes the ledger from the fixture tree", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", DOM_TS);
    writeFixture(root, "apps/desktop/src/b.test.ts", WIRING_MAJORITY);
    const result = run(root, ["--update"]);
    expect(result.status, result.stderr).toBe(0);
    const again = run(root);
    expect(again.status, again.stderr).toBe(0);
  });
});