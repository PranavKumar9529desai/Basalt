import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-asset-marks.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "asset-marks-"));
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

function run(root: string) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("check-asset-marks", () => {
  it("passes on an empty fixture root", () => {
    expect(run(freshRoot()).status).toBe(0);
  });

  it("passes on vector-only brand marks", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "assets/branding/basalt-mark.svg",
      '<svg viewBox="0 0 32 32"><polygon points="1,1 2,2 3,3" /></svg>\n',
    );
    expect(run(root).status).toBe(0);
  });

  it("rejects an embedded raster <image> inside a brand SVG mark", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "assets/branding/basalt-mark.svg",
      '<svg><image href="https://example.com/mark.png" width="32" height="32" /></svg>\n',
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("EMBEDDED_RASTER_IN_BRAND_MARK");
    expect(result.stderr).toContain("basalt-mark.svg");
  });

  it("rejects data:image/ payloads in UI brand mark source", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "packages/ui/src/components/brand/mark.ts",
      'export const mark = "data:image/png;base64,AAAA";\n',
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("EMBEDDED_RASTER_IN_BRAND_MARK");
    expect(result.stderr).toContain("brand/mark.ts");
  });

  it("ignores raster data outside brand mark assets", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "docs/example.md",
      "![image](data:image/png;base64,AAAA)\n",
    );
    writeFixture(
      root,
      "packages/ui/src/components/preview.ts",
      'const sample = "data:image/png;base64,AAAA";\n',
    );
    expect(run(root).status).toBe(0);
  });
});
