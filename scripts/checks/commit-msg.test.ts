import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const HOOK = new URL("../../.githooks/commit-msg", import.meta.url).pathname;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runHook(message: string) {
  const dir = mkdtempSync(join(tmpdir(), "basalt-commit-msg-"));
  dirs.push(dir);
  const file = join(dir, "COMMIT_EDITMSG");
  writeFileSync(file, message, "utf8");
  return spawnSync("sh", [HOOK, file], { encoding: "utf8" });
}

describe(".githooks/commit-msg", () => {
  it("accepts a conventional commit message with scope", () => {
    const res = runHook("feat(agent): add visibility-safe frame wait\n");
    expect(res.status).toBe(0);
  });

  it("accepts merge commits and revert commits", () => {
    expect(runHook("Merge branch 'main' into feat/test\n").status).toBe(0);
    expect(runHook('Revert "feat(agent): bad change"\n').status).toBe(0);
  });

  it("rejects non-conventional commit subjects", () => {
    const res = runHook("fixed stuff\n");
    expect(res.status).not.toBe(0);
  });

  it("rejects Co-Authored-By trailers", () => {
    const res = runHook(
      "fix(ui): repair button focus\n\nCo-Authored-By: Bot <bot@example.com>\n",
    );
    expect(res.status).not.toBe(0);
  });
});
