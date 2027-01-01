import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CTL = path.join(ROOT, "scripts/agent/ctl.ts");

function runCtl(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("bun", [CTL, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 20_000,
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

describe("agent CLI --json stdout purity", () => {
  it("doctor --json prints only valid JSON even when the app is unreachable", () => {
    const result = runCtl(["doctor", "--json", "--port", "1"]);
    expect(result.status).toBe(2);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(parsed.usable).toBe(false);
    expect(parsed.verdict).toBe("unusable");
    expect(parsed).toHaveProperty("worktree");
    expect(parsed).toHaveProperty("git");
    expect(parsed).toHaveProperty("addon");
    expect(parsed).toHaveProperty("wasm");
    expect(parsed).toHaveProperty("rustWasmTarget");
    expect(result.stdout.trim().startsWith("{")).toBe(true);
    expect(result.stdout).not.toContain("$ bun ");
  }, 25_000);

  it("list --json emits valid JSON on failure and routes diagnostics to stderr", () => {
    const result = runCtl(["list", "--json", "--port", "1"]);
    expect(result.status).toBe(2);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(parsed.ok).toBe(false);
    expect(typeof parsed.error).toBe("string");
    expect(result.stderr).toContain("No CDP");
  }, 25_000);

  it("screenshot --json reports option errors as JSON without touching CDP", () => {
    const result = runCtl(["screenshot", "--json", "--surface", "not-a-surface"]);
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("unknown surface");
    expect(result.stderr).toContain("agent:screenshot");
  });

  it("call --json emits a JSON error envelope for invalid arguments", () => {
    const result = runCtl(["call", "app_state", "not-json", "--json"]);
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(parsed.ok).toBe(false);
    expect(parsed.tool).toBe("app_state");
  });
});
