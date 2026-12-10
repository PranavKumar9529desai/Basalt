import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

function entryPath(root: string, relative: string) {
  return join(root, "scripts/checks/test-scope.allow", `${relative}.json`);
}

function writeLedger(root: string, ledger: { dom: string[]; wiring: string[] }) {
  for (const file of ledger.dom) {
    const kinds = ["dom"];
    if (ledger.wiring.includes(file)) kinds.push("wiring");
    writeFixture(root, join("scripts/checks/test-scope.allow", `${file}.json`), `${JSON.stringify(kinds)}\n`);
  }
  for (const file of ledger.wiring) {
    if (ledger.dom.includes(file)) continue;
    writeFixture(root, join("scripts/checks/test-scope.allow", `${file}.json`), `${JSON.stringify(["wiring"])}\n`);
  }
  if (ledger.dom.length === 0 && ledger.wiring.length === 0) {
    mkdirSync(join(root, "scripts/checks/test-scope.allow"), { recursive: true });
  }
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

const DOM_AND_WIRING_TS = [
  'import { render } from "@testing-library/react";',
  'import { describe, expect, it, vi } from "vitest";',
  "const fn = vi.fn();",
  'describe("x", () => { it("calls", () => { render(null); fn(); fn(); fn(); expect(fn).toHaveBeenCalledTimes(3); expect(fn).toHaveBeenCalled(); expect(fn).toHaveBeenCalledWith(1); expect(fn).toHaveBeenCalledWith(2); expect(fn).toHaveBeenCalledWith(3); }); });',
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

  it("passes when one entry file ledgeres both kinds for a file", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", DOM_AND_WIRING_TS);
    writeLedger(root, {
      dom: ["apps/desktop/src/a.test.ts"],
      wiring: ["apps/desktop/src/a.test.ts"],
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

  it("--update writes per-entry files from the fixture tree", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", DOM_AND_WIRING_TS);
    writeFixture(root, "apps/desktop/src/b.test.ts", WIRING_MAJORITY);
    const result = run(root, ["--update"]);
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(entryPath(root, "apps/desktop/src/a.test.ts"), "utf8")).toBe(
      '["dom","wiring"]\n',
    );
    expect(readFileSync(entryPath(root, "apps/desktop/src/b.test.ts"), "utf8")).toBe(
      '["wiring"]\n',
    );
    const again = run(root);
    expect(again.status, again.stderr).toBe(0);
  });

  it("--update removes entry files for files that no longer trigger", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/src/a.test.ts", PURE);
    writeLedger(root, { dom: ["apps/desktop/src/a.test.ts"], wiring: [] });
    const result = run(root, ["--update"]);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(entryPath(root, "apps/desktop/src/a.test.ts"))).toBe(false);
    const again = run(root);
    expect(again.status, again.stderr).toBe(0);
  });
});
