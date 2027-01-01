import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-context-docs.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "context-docs-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function write(root: string, relative: string, content: string) {
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function baseFiles(): Record<string, string> {
  return {
    "AGENTS.md": "# Agents\n",
    "ARCHITECTURE.md": "# Architecture\n",
    "CONVENTIONS.md": "# Conventions\n",
    "GLOSSARY.md": "# Glossary\n",
    "README.md": "# Readme\n",
    "docs/adr/README.md": "# ADR Index\n",
    "package.json": JSON.stringify({
      scripts: { lint: "x", typecheck: "x", "test:bounded": "x" },
    }),
    "apps/desktop/package.json": JSON.stringify({
      scripts: { typecheck: "x" },
    }),
    ".oxlintrc.json": JSON.stringify({
      rules: { "basalt/no-raw-button-in-apps": "error" },
    }),
    "oxlint-plugins/basalt-architecture.mjs":
      'export default {\n  rules: {\n    "no-raw-button-in-apps": noRawButton,\n  },\n};\n',
  };
}

function makeRoot(overrides: Record<string, string> = {}) {
  const root = freshRoot();
  for (const [relative, content] of Object.entries({
    ...baseFiles(),
    ...overrides,
  })) {
    write(root, relative, content);
  }
  return root;
}

function run(root: string) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("context-doc checker", () => {
  it("passes a valid steering and skill doc tree", () => {
    const result = run(makeRoot());
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
  });

  it("rejects combined AGENTS.md + ARCHITECTURE.md over 32 KiB when each file is under its own cap", () => {
    const root = makeRoot({
      "AGENTS.md": `# Agents\n${"a".repeat(16_000)}\n`,
      "ARCHITECTURE.md": `# Architecture\n${"b".repeat(17_000)}\n`,
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /AGENTS\.md \+ ARCHITECTURE\.md are \d+ bytes combined \(max 32768\)/,
    );
  });

  it("rejects ARCHITECTURE.md over its own byte budget", () => {
    const root = makeRoot({
      "ARCHITECTURE.md": `# Architecture\n${"b".repeat(25_000)}\n`,
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /ARCHITECTURE\.md is \d+ bytes \(max 24576\)/,
    );
  });

  it("checks links in ARCHITECTURE.md, GLOSSARY.md, docs/adr/README.md, and repo skills", () => {
    const root = makeRoot({
      "ARCHITECTURE.md": "# Architecture\n\n[broken](./missing-arch.md)\n",
      "GLOSSARY.md": "# Glossary\n\n[broken](./missing-glossary.md)\n",
      "docs/adr/README.md": "# ADR Index\n\n[broken](./missing-adr.md)\n",
      ".agents/skills/sample/SKILL.md":
        "# Sample\n\n[broken](./missing-skill.md)\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    for (const [file, target] of [
      ["ARCHITECTURE.md", "./missing-arch.md"],
      ["GLOSSARY.md", "./missing-glossary.md"],
      ["docs/adr/README.md", "./missing-adr.md"],
      [".agents/skills/sample/SKILL.md", "./missing-skill.md"],
    ]) {
      expect(result.stderr).toContain(
        `${file}: link target missing — ${target}`,
      );
    }
  });

  it("checks anchors and ignores links inside inline code examples", () => {
    const root = makeRoot({
      ".agents/skills/sample/SKILL.md":
        "# Sample\n\n[ok](./reference.md#present)\n[bad](./reference.md#absent)\n\nExample: `see [x](./missing.md)`.\n",
      ".agents/skills/sample/reference.md": "# Reference\n\n## Present\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "link anchor missing — ./reference.md#absent",
    );
    expect(result.stderr).not.toContain("missing.md");
  });

  it("checks bun run scripts across steering docs and skills with package scoping", () => {
    const root = makeRoot({
      "AGENTS.md":
        "# Agents\n\n`cd apps/desktop && bun run typecheck`\n`cd apps/desktop && bun run missing-desktop`\n",
      "ARCHITECTURE.md": "# Architecture\n\nRun `bun run missing-arch`.\n",
      "GLOSSARY.md": "# Glossary\n\nRun `bun run missing-glossary`.\n",
      "docs/adr/README.md": "# ADR Index\n\nRun `bun run missing-adr`.\n",
      ".agents/skills/sample/SKILL.md":
        "# Sample\n\nRun `bun run missing-skill`.\n",
      "packages/theme/package.json": JSON.stringify({
        scripts: { "build:tokens": "x" },
      }),
      "CONVENTIONS.md":
        "# Conventions\n\n`bun run --cwd packages/theme build:tokens`\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    for (const [file, line, name, where] of [
      ["ARCHITECTURE.md", "3", "missing-arch", "package.json"],
      ["GLOSSARY.md", "3", "missing-glossary", "package.json"],
      ["docs/adr/README.md", "3", "missing-adr", "package.json"],
      [".agents/skills/sample/SKILL.md", "3", "missing-skill", "package.json"],
      ["AGENTS.md", "4", "missing-desktop", "apps/desktop/package.json"],
    ]) {
      expect(result.stderr).toContain(
        `${file}:${line}: bun run ${name} is not a script in ${where}`,
      );
    }
    expect(result.stderr).not.toContain("bun run typecheck");
    expect(result.stderr).not.toContain("build:tokens is not a script");
  });

  it("accepts cited basalt rules that are exported and enabled", () => {
    const root = makeRoot({
      "ARCHITECTURE.md":
        "# Architecture\n\n[lint: basalt/no-raw-button-in-apps]\n",
    });

    expect(run(root).status).toBe(0);
  });

  it("rejects a cited basalt rule missing from .oxlintrc.json", () => {
    const root = makeRoot({
      ".oxlintrc.json": JSON.stringify({ rules: {} }),
      "ARCHITECTURE.md":
        "# Architecture\n\n[lint: basalt/no-raw-button-in-apps]\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "ARCHITECTURE.md: basalt/no-raw-button-in-apps is not enabled in .oxlintrc.json",
    );
  });

  it("treats a rule set to off as not enabled", () => {
    const root = makeRoot({
      ".oxlintrc.json": JSON.stringify({
        rules: { "basalt/no-raw-button-in-apps": "off" },
      }),
      "ARCHITECTURE.md":
        "# Architecture\n\n[lint: basalt/no-raw-button-in-apps]\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "ARCHITECTURE.md: basalt/no-raw-button-in-apps is not enabled in .oxlintrc.json",
    );
  });

  it("rejects a cited basalt rule the plugin does not export", () => {
    const root = makeRoot({
      "ARCHITECTURE.md":
        "# Architecture\n\n[lint: basalt/no-ghost-rule]\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "ARCHITECTURE.md: basalt/no-ghost-rule is not exported by oxlint-plugins/basalt-architecture.mjs",
    );
  });

  it("rejects duplicate ADR numeric prefixes", () => {
    const root = makeRoot({
      "docs/adr/foundations/0100-a.md": "# A\n",
      "docs/adr/performance/0100-b.md": "# B\n",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("duplicate ADR number 100");
  });
});
