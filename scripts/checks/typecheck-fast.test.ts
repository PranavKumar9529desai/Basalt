import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const checker = fileURLToPath(
  new URL("./typecheck-fast.mjs", import.meta.url),
);
const tsc = fileURLToPath(
  new URL("../../node_modules/.bin/tsc", import.meta.url),
);

const diagnosticCodes = (output: string): string[] =>
  [...output.matchAll(/TS\d+/g)].map((match) => match[0]).sort();

let fixture: string;

beforeAll(() => {
  fixture = mkdtempSync(path.join(tmpdir(), "basalt-typecheck-fast-"));
  mkdirSync(path.join(fixture, "cache"));
});

afterAll(() => {
  rmSync(fixture, { recursive: true, force: true });
});

const check = (source: string, name: string) => {
  const project = path.join(fixture, `${name}.tsconfig.json`);
  writeFileSync(
    project,
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, skipLibCheck: true },
      include: [`${name}.ts`],
    }),
  );
  writeFileSync(path.join(fixture, `${name}.ts`), source);
  const cacheDir = path.join(fixture, "cache", name);
  mkdirSync(cacheDir, { recursive: true });
  const advisory = spawnSync(
    process.execPath,
    [checker, "--project", project, "--cache-dir", cacheDir],
    { encoding: "utf8" },
  );
  const authoritative = spawnSync(tsc, ["--noEmit", "-p", project], {
    encoding: "utf8",
  });
  return { advisory, authoritative };
};

describe("fast advisory checker parity", () => {
  it("reports the same diagnostic identifiers as the authoritative compiler on a seeded error", () => {
    const { advisory, authoritative } = check(
      'const answer: number = "forty-two";\nexport { answer };\n',
      "bad",
    );
    expect(advisory.status).not.toBe(0);
    expect(authoritative.status).not.toBe(0);
    expect(diagnosticCodes(advisory.stdout + advisory.stderr)).toEqual(
      diagnosticCodes(authoritative.stdout + authoritative.stderr),
    );
  }, 30_000);

  it("passes a clean project that the authoritative compiler also passes", () => {
    const { advisory, authoritative } = check(
      "const answer: number = 42;\nexport { answer };\n",
      "good",
    );
    expect(advisory.status).toBe(0);
    expect(authoritative.status).toBe(0);
  }, 30_000);
});

describe("compiler resolution", () => {
  it("uses the compiler found in the project's own workspace", () => {
    const dir = path.join(fixture, "nearest");
    const binDir = path.join(dir, "node_modules", ".bin");
    mkdirSync(binDir, { recursive: true });
    writeFileSync(path.join(binDir, "tsc"), "#!/bin/sh\nexit 7\n", {
      mode: 0o755,
    });
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true },
        include: ["ok.ts"],
      }),
    );
    writeFileSync(path.join(dir, "ok.ts"), "export const ok = 1;\n");
    const result = spawnSync(
      process.execPath,
      [
        checker,
        "--project",
        path.join(dir, "tsconfig.json"),
        "--cache-dir",
        path.join(dir, "cache"),
      ],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(1);
  }, 30_000);
});

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { scripts: Record<string, string> };

describe("advisory checker wiring", () => {
  it("exposes the advisory gate as a root script", () => {
    expect(pkg.scripts["typecheck:fast"]).toContain(
      "scripts/checks/typecheck-fast.mjs",
    );
  });

  it("keeps the authoritative compiler as the only release typecheck gate", () => {
    expect(pkg.scripts["check:release"]).toContain(
      "bun run --cwd apps/desktop typecheck",
    );
    expect(pkg.scripts["check:release"]).not.toContain("typecheck:fast");
    expect(pkg.scripts.release).not.toContain("typecheck:fast");
  });
});

const read = (relative: string): string =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

describe("documented roles", () => {
  const doc = read("docs/conventions/typecheck-gates.md");
  const readme = read("README.md");
  const releaseDoc = read("docs/conventions/release-path.md");

  it("names both commands and places them in their roles", () => {
    for (const source of [doc, readme]) {
      expect(source).toContain("bun run typecheck:fast");
      expect(source).toContain("bun run --cwd apps/desktop typecheck");
      expect(source).toContain("advisory");
    }
    expect(releaseDoc).toContain("typecheck-gates.md");
  });

  it("does not advertise the advisory checker as authoritative", () => {
    expect(doc).toContain("not the release gate");
    expect(doc).toContain("never emits");
  });

  it("records the measured speed on this repository", () => {
    expect(doc).toContain("Measured on this repository");
    expect(doc).toMatch(/Warm advisory:\s*[\d.]+ s/);
    expect(doc).toMatch(/Cold authoritative:\s*[\d.]+ s/);
  });
});
