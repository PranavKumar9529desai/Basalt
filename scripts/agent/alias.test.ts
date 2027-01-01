import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_DIR, importWithAgentAlias, resolveAgentSpecifier, rewriteAgentImports } from "./alias";

const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-alias-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("scratch @agent/* resolution", () => {
  it("resolves @agent/* to absolute file URLs and rejects escapes", () => {
    const session = resolveAgentSpecifier("@agent/session");
    expect(session.startsWith("file://")).toBe(true);
    expect(session.endsWith("/scripts/agent/session.ts")).toBe(true);
    expect(resolveAgentSpecifier("@agent/scenarios/editor-reveal")).toContain(
      "/scripts/agent/scenarios/editor-reveal.ts",
    );
    expect(() => resolveAgentSpecifier("@agent/../package.json")).toThrow(/escapes/);
    expect(() => resolveAgentSpecifier("@agent/does-not-exist")).toThrow(/cannot resolve/);
  });

  it("rewrites static, dynamic and require imports", () => {
    const source = [
      'import { check } from "@agent/checks";',
      'const s = await import("@agent/session");',
      'const a = require("@agent/input");',
    ].join("\n");
    const rewritten = rewriteAgentImports(source, AGENT_DIR);
    expect(rewritten.changed).toBe(true);
    expect(rewritten.rewritten["@agent/checks"]).toContain("/scripts/agent/checks.ts");
    expect(rewritten.code).not.toContain('"@agent/checks"');
    expect(rewritten.code).toContain(rewritten.rewritten["@agent/checks"]!);
  });

  it("executes a scratch script with @agent/* and relative imports from outside the worktree", () => {
    const scratch = tempDir();
    fs.writeFileSync(path.join(scratch, "helper.ts"), 'export const helper = () => "relative-ok";\n');
    const script = path.join(scratch, "probe.ts");
    fs.writeFileSync(
      script,
      [
        'import { check } from "@agent/checks";',
        'import { helper } from "./helper";',
        'console.log(`CHECK=${typeof check} REL=${helper()}`);',
      ].join("\n"),
    );
    const runner = path.join(scratch, "run.ts");
    const aliasUrl = new URL("./alias.ts", import.meta.url).href;
    fs.writeFileSync(
      runner,
      [
        `import { importWithAgentAlias } from ${JSON.stringify(aliasUrl)};`,
        "await importWithAgentAlias(process.argv[2]!);",
      ].join("\n"),
    );
    const output = execFileSync("bun", [runner, script], {
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(output.trim()).toBe("CHECK=function REL=relative-ok");
    expect(fs.readdirSync(scratch).some((name) => name.includes("agent-resolved"))).toBe(false);
  });

  it("leaves scripts without aliases untouched", async () => {
    const scratch = tempDir();
    const script = path.join(scratch, "plain.ts");
    fs.writeFileSync(script, 'console.log("plain-ok");\n');
    const originalLog = console.log;
    const messages: string[] = [];
    console.log = (...args: unknown[]) => messages.push(args.join(" "));
    try {
      await importWithAgentAlias(script);
    } finally {
      console.log = originalLog;
    }
    expect(messages).toContain("plain-ok");
  });
});
