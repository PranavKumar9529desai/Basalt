import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-runtime-globals.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "runtime-globals-"));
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

describe("check-runtime-globals", () => {
  it("passes on an empty fixture root", () => {
    expect(run(freshRoot()).status).toBe(0);
  });

  it("allows HostDevBridge and the one early-IPC __basaltStart handoff", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/shared/dev/hostDevBridge.ts",
      'export const keys = { app: "__basaltAppRuntime" };\n',
    );
    writeFixture(
      root,
      "apps/desktop/src/renderer/main.ts",
      "const start = window.__basaltStart ?? performance.now();\n",
    );
    writeFixture(
      root,
      "apps/desktop/src/renderer/index.html",
      "<script>window.__basaltStart = performance.now();</script>\n",
    );
    expect(run(root).status).toBe(0);
  });

  it.each([
    ["window.__basaltAppRuntime = value;", "window"],
    ["const v = globalThis.__basaltAgent;", "globalThis"],
    ['const v = window["__basaltProbe"];', "computed"],
    ["const v = self.__basaltCommitCount;", "self"],
    ["window.__featureGlobal = 1;", "ad-hoc"],
  ])("fails on direct runtime global access (%s)", (source) => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/features/notes/note.ts",
      `${source}\nexport const ok = true;\n`,
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("RUNTIME_GLOBAL");
  });

  it("fails on a direct window.__basalt access in an HTML inline script", () => {
    const root = freshRoot();
    writeFixture(
      root,
      "apps/desktop/src/renderer/index.html",
      "<script>window.__basaltAgent = {};</script>\n",
    );
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("RUNTIME_GLOBAL");
  });
});
