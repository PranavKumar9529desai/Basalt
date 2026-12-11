import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-ui-docs.ts");
const dirs = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "ui-docs-"));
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

function createDoc(name, content) {
  const full = join(freshRoot(), "docs/ui/adapters", `${name}.md`);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

function createReadme(pairs) {
  // pairs is array of [name, exports]
  let lines = ["# UI Adapter Documentation Index", "", "| Adapter | Exports |", "|---------|---------|"];
  for (const [name, exports] of pairs) {
    lines.push(`| ${name} | ${exports} |`);
  }
  lines.push("");
  return lines.join("\n");
};

describe("check-ui-docs", () => {
  it("passes when doc files have README rows and matching exports", () => {
    const root = freshRoot();
    // Create doc files
    createDoc("toggle", "| Exports |\n|---------| |\n| pressed | geometry |");
    createDoc("search-input", "| Exports |\n|---------| |\n| ref | onClear |");
    // Create README with rows for both adapters
    const readme = createReadme([["toggle", "pressed | geometry"], ["search-input", "ref | onClear"]]);
    writeFixture(root, "docs/ui/adapters/README.md", readme);
    const result = run(root);
    expect(result.status).toBe(0)
  });

  it("fails when doc file missing from README", () => {
    const root = freshRoot();
    createDoc("toggle", "| Exports |\n|---------| |\n| pressed | geometry |");
    const readme = createReadme([["search-input", "ref | onClick"]]);
    writeFixture(root, "docs/ui/adapters/README.md", readme);
    const result = run(root);
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("MISSING_README_ROW")
  });

  it("fails when exports mismatch", () => {
    const root = freshRoot();
    createDoc("toggle", "| Exports |\n|---------| |\n| pressed | geometry |");
    const readme = createReadme([["toggle", "pressed | geometry | value"]]);
    writeFixture(root, "docs/ui/adapters/README.md", readme);
    const result = run(root);
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("EXPORT_MISMATCH")
  });

  it("passes on clean fixture", () => {
    const root = freshRoot();
    createDoc("toggle", "| Exports |\n|---------| |\n| pressed | geometry |");
    const readme = createReadme([["toggle", "pressed | geometry"]]);
    writeFixture(root, "docs/ui/adapters/README.md", readme);
    const result = run(root);
    expect(result.status).toBe(0)
  });
});
