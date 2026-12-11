import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-ui-contract.mjs");
const dirs = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "ui-contract-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

function writeFixture(root, relative, content) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function run(root, extra = []) {
  return spawnSync("node", [SCRIPT, "--root", root, ...extra], {
    encoding: "utf8",
  });
};

describe("check-ui-contract", () => {
  it("passes when no deleted modules exist", () => {
    const root = freshRoot();
    const result = run(root);
    expect(result.status).toBe(0)
  });

  it("fails when a deleted module still exists", () => {
    const root = freshRoot();
    // Create a file that matches a deleted module path
    writeFixture(root, "pane-filter-input.tsx", "// deleted module test");
    const result = run(root);
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("DELETED_MODULE_STILL_EXISTS")
  });

  it("fails when InputClearButton is imported from non-allowlisted path", () => {
    const root = freshRoot();
    // Create a file that imports InputClearButton from non-allowlisted path
    writeFixture(root, "packages/ui/src/components/button.tsx", `
import InputClearButton from "external-library";
export default function Button() { return null; }
`);
    const result = run(root);
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("INPUT_CLEAR_NON_ALLOWLIST")
  });

  it("passes on clean fixture with no issues", () => {
    const root = freshRoot();
    // Create a simple file that doesn't trigger any checks
    writeFixture(root, "packages/ui/src/components/button.tsx", `
export default function Button() { return null; }
`);
    const result = run(root);
    expect(result.status).toBe(0)
  });
});
