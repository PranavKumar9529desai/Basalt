// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkPureLeafGraph } from "./check-pure-leaf-graph.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const tempDirs: string[] = [];

function makeFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "basalt-pure-leaf-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-pure-leaf-graph", () => {
  it("passes on the real repository pure leaf entries", () => {
    const { failures, results } = checkPureLeafGraph(REPO_ROOT);
    expect(results.length).toBeGreaterThanOrEqual(10);
    expect(failures).toEqual([]);
  });

  it("ignores type-only React imports and passes pure runtime graphs", () => {
    const root = makeFixture({
      "packages/sample/package.json": JSON.stringify({
        name: "@workspace/sample",
        exports: { ".": "./src/index.ts" },
      }),
      "packages/sample/src/index.ts":
        'import type { ReactNode } from "react";\nexport type Child = ReactNode;\nexport { helper } from "./helper";\n',
      "packages/sample/src/helper.ts": "export const helper = () => 1;\n",
    });
    const { failures } = checkPureLeafGraph(root, ["@workspace/sample"]);
    expect(failures).toEqual([]);
  });

  it("fails when a pure leaf transitively reaches react or a TSX module", () => {
    const root = makeFixture({
      "packages/leaky/package.json": JSON.stringify({
        name: "@workspace/leaky",
        exports: { ".": "./src/index.ts" },
      }),
      "packages/leaky/src/index.ts": 'export { widget } from "./widget";\n',
      "packages/leaky/src/widget.ts": 'export { View } from "./View";\n',
      "packages/leaky/src/View.tsx":
        'import { useState } from "react";\nexport const View = () => useState(0);\n',
    });
    const { failures } = checkPureLeafGraph(root, ["@workspace/leaky"]);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.violations.join("\n")).toContain("View.tsx");
    expect(failures[0]?.violations.join("\n")).toContain("react");
  });
});
