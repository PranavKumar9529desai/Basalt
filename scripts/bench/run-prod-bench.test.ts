import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const BUN = process.execPath.endsWith("bun") ? process.execPath : "bun";
const tempDirs: string[] = [];

function freshDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("run-prod-bench CLI guards", () => {
  it("fails fast when the packaged binary is missing", () => {
    const root = freshDir("pb-missing-");
    const result = spawnSync(
      BUN,
      [
        join(ROOT, "scripts/bench/run-prod-bench.ts"),
        "--binary",
        join(root, "missing-desktop"),
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("prod bench binary missing");
  });

  it("rejects vaults smaller than 25k notes unless --small-vault is passed", () => {
    const root = freshDir("pb-small-");
    const fakeBin = join(root, "desktop");
    writeFileSync(fakeBin, "#!/bin/sh\n");
    chmodSync(fakeBin, 0o755);
    const smallVault = join(root, "vault");
    mkdirSync(smallVault, { recursive: true });
    writeFileSync(join(smallVault, "Note.md"), "# tiny\n");

    const result = spawnSync(
      BUN,
      [
        join(ROOT, "scripts/bench/run-prod-bench.ts"),
        "--binary",
        fakeBin,
        "--vault",
        smallVault,
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: { ...process.env, TMPDIR: join(root, "tmp") },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("AGENTS.md §6 requires ≥25k notes");
  });

  it("fails before launch when BASALT_REPORTS_DIR disagrees", () => {
    const root = freshDir("pb-reports-");
    const fakeBin = join(root, "desktop");
    writeFileSync(fakeBin, "#!/bin/sh\n");
    chmodSync(fakeBin, 0o755);

    const result = spawnSync(
      BUN,
      [join(ROOT, "scripts/bench/run-prod-bench.ts"), "--binary", fakeBin],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          TMPDIR: join(root, "tmp"),
          BASALT_REPORTS_DIR: join(root, "wrong-reports"),
        },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("BASALT_REPORTS_DIR=");
  });
});

describe("bench:doctor", () => {
  it("reports JSON verdict and exits non-zero when BASALT_REPORTS_DIR disagrees", () => {
    const root = freshDir("pb-doctor-");
    const result = spawnSync(
      BUN,
      [join(ROOT, "scripts/bench/doctor.ts"), "--json"],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          TMPDIR: join(root, "tmp"),
          BASALT_REPORTS_DIR: join(root, "wrong-reports"),
        },
      },
    );
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout) as {
      verdict: string;
      checks: Array<{ name: string; status: string }>;
    };
    expect(parsed.verdict).toBe("unusable");
    expect(
      parsed.checks.find((c) => c.name === "reports-dir")?.status,
    ).toBe("fail");
  });
});

describe("memory-attribution fast-fail & phase watchdog", () => {
  it("aborts immediately when the phase inactivity watchdog fires and names the stuck phase", () => {
    const root = freshDir("pb-watchdog-");
    const tmp = join(root, "tmp");
    const vault = join(root, "vault");
    mkdirSync(tmp, { recursive: true });
    mkdirSync(vault, { recursive: true });
    writeFileSync(join(vault, "Note.md"), "# note\n");

    const port = 19222 + Math.floor(Math.random() * 1000);
    const fakeBin = join(root, "fake-desktop");
    writeFileSync(
      fakeBin,
      `#!/usr/bin/env bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.argv.find((a) => a.startsWith("--remote-debugging-port="))?.split("=")[1] ?? ${port});
const reportsDir = join(process.env.TMPDIR ?? "/tmp", "basalt-reports");
mkdirSync(reportsDir, { recursive: true });

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/json/list") {
      return Response.json([{ type: "page", url: "app://basalt/index.html", webSocketDebuggerUrl: \`ws://127.0.0.1:\${port}/page\` }]);
    }
    if (url.pathname === "/page" && srv.upgrade(req)) return;
    return new Response("not found", { status: 404 });
  },
  websocket: {
    message(ws, raw) {
      const msg = JSON.parse(String(raw));
      if (msg.method === "Runtime.evaluate") {
        const expr = msg.params?.expression ?? "";
        if (expr.includes("querySelectorAll('.cm-editor')")) {
          ws.send(JSON.stringify({ id: msg.id, result: { result: { value: 1 } } }));
          return;
        }
        if (expr.includes("typeof window.runBench")) {
          ws.send(JSON.stringify({ id: msg.id, result: { result: { value: true } } }));
          return;
        }
        if (expr.includes("window.runBench(")) {
          writeFileSync(
            join(reportsDir, "bench-progress.json"),
            JSON.stringify({ seq: 1, event: "phase-start", surface: "document-preview", tier: "markdown", phase: "open-warm" }),
          );
          ws.send(JSON.stringify({ id: msg.id, result: { result: { value: undefined } } }));
          return;
        }
      }
      ws.send(JSON.stringify({ id: msg.id, result: {} }));
    },
  },
});

console.log("[index] complete");
setInterval(() => {}, 1000);
`,
    );
    chmodSync(fakeBin, 0o755);

    const result = spawnSync(
      BUN,
      [
        join(ROOT, "scripts/bench/memory-attribution.ts"),
        "--vault",
        vault,
        "--label",
        "watchdog-test",
        "--binary",
        fakeBin,
        "--port",
        String(port),
        "--out",
        join(root, "out"),
        "--settle",
        "0",
        "--no-gc",
        "--bench",
        "document-preview",
        "--wait-log",
        "^\\[index\\] complete$",
        "--phase-timeout",
        "1200",
        "--bench-timeout",
        "10000",
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: { ...process.env, TMPDIR: tmp },
      },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stalled for");
    expect(result.stderr).toContain("surface=document-preview");
    expect(result.stderr).toContain("tier=markdown");
    expect(result.stderr).toContain("phase=open-warm");
  }, 15_000);
});
