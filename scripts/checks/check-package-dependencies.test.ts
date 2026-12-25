import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-package-dependencies.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "package-deps-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function writeFixture(root: string, relative: string, content: object | string) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

function run(root: string) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("check-package-dependencies", () => {
  it("passes on an empty fixture root", () => {
    expect(run(freshRoot()).status).toBe(0);
  });

  it("passes a React-free first-party package and desktop manifest with vendor React", () => {
    const root = freshRoot();
    writeFixture(root, "packages/utils/package.json", {
      name: "@workspace/utils",
      exports: { ".": "./src/index.ts", "./pure": "./src/pure.ts" },
      dependencies: {},
    });
    writeFixture(root, "apps/desktop/package.json", {
      name: "desktop",
      devDependencies: { react: "catalog:default", "react-dom": "catalog:default" },
    });
    expect(run(root).status).toBe(0);
  });

  it.each([
    ["react", "dependencies"],
    ["react-dom", "devDependencies"],
    ["@types/react", "devDependencies"],
    ["@ui-sdk/react", "dependencies"],
    ["@workspace/views", "dependencies"],
    ["@testing-library/react", "devDependencies"],
    ["zustand", "dependencies"],
  ])("fails when a first-party package adds %s in %s", (name, section) => {
    const root = freshRoot();
    writeFixture(root, "packages/utils/package.json", {
      name: "@workspace/utils",
      [section]: { [name]: "1.0.0" },
    });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FORBIDDEN_PACKAGE_DEPENDENCY");
    expect(result.stderr).toContain(name);
  });

  it("fails when desktop re-adds the removed @ui-sdk/react or views dependencies", () => {
    const root = freshRoot();
    writeFixture(root, "apps/desktop/package.json", {
      name: "desktop",
      devDependencies: { "@ui-sdk/react": "0.1.0", "@workspace/views": "workspace:*" },
    });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("@ui-sdk/react");
    expect(result.stderr).toContain("@workspace/views");
  });

  it("fails when a package re-exports a removed react entrypoint", () => {
    const root = freshRoot();
    writeFixture(root, "packages/utils/package.json", {
      name: "@workspace/utils",
      exports: { ".": "./src/index.ts", "./react": "./src/react.ts" },
    });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("REMOVED_REACT_EXPORT");
  });

  it("fails when a package directory still claims the legacy views name", () => {
    const root = freshRoot();
    writeFixture(root, "packages/views/package.json", {
      name: "@workspace/views",
      exports: { ".": "./src/index.ts" },
    });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("LEGACY_PACKAGE_PRESENT");
  });
});
