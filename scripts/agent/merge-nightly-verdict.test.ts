import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/agent/merge-nightly-verdict.py");
const dirs: string[] = [];

const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "nightly-verdict-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function writeEnv(dir: string, overrides: Record<string, unknown> = {}): void {
  const files: Record<string, unknown> = {
    "boot.json": { pass: true, reach: { booted: true, vaultOpen: true } },
    "lifecycle.json": {
      pass: true,
      reach: { openedNote: true, typed: true, saved: true, savedToDisk: true },
    },
    "negative.json": { pass: false, reach: { openedNote: false } },
    ...overrides,
  };
  const exits: Record<string, string> = {
    "boot.exit": "0",
    "lifecycle.exit": "0",
    "negative.exit": "1",
  };
  for (const [name, value] of Object.entries(files)) {
    if (value !== null) writeFileSync(join(dir, name), JSON.stringify(value));
  }
  for (const [name, value] of Object.entries(exits))
    writeFileSync(join(dir, name), value);
}

function runMerger(dir: string) {
  return spawnSync("python3", [SCRIPT, dir], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_SHA: "abc123",
      GITHUB_EVENT_NAME: "schedule",
    },
  });
}

describe("nightly verdict merger", () => {
  it("passes when boot, lifecycle and the negative control all hold", () => {
    const dir = freshDir();
    writeEnv(dir);
    const result = runMerger(dir);
    expect(result.status, result.stderr).toBe(0);
    const verdict = JSON.parse(
      readFileSync(join(dir, "verdict.json"), "utf8"),
    ) as {
      verdict: string;
      sha: string;
      scenarios: { "negative-control": { ok: boolean } };
    };
    expect(verdict.verdict).toBe("pass");
    expect(verdict.sha).toBe("abc123");
    expect(verdict.scenarios["negative-control"].ok).toBe(true);
  });

  it("fails when the negative control unexpectedly passes", () => {
    const dir = freshDir();
    writeEnv(dir, {
      "negative.json": { pass: true, reach: { openedNote: true } },
    });
    writeFileSync(join(dir, "negative.exit"), "0");
    const result = runMerger(dir);
    expect(result.status).toBe(1);
    const verdict = JSON.parse(
      readFileSync(join(dir, "verdict.json"), "utf8"),
    ) as {
      verdict: string;
      scenarios: { "negative-control": { ok: boolean } };
    };
    expect(verdict.verdict).toBe("fail");
    expect(verdict.scenarios["negative-control"].ok).toBe(false);
  });

  it("fails when a scenario fragment is missing", () => {
    const dir = freshDir();
    writeEnv(dir, { "lifecycle.json": null });
    const result = runMerger(dir);
    expect(result.status).toBe(1);
    const verdict = JSON.parse(
      readFileSync(join(dir, "verdict.json"), "utf8"),
    ) as {
      verdict: string;
    };
    expect(verdict.verdict).toBe("fail");
  });
});
