import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/checks/check-adr-evidence.mjs");
const dirs: string[] = [];

const freshRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "adr-evidence-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** Fixture ADRs carry only the metadata the gate reads, plus a title. */
function writeAdr(
  root: string,
  name: string,
  options: { status: string; claims?: boolean; archive?: string },
) {
  const relative = `docs/adr/performance/${name}`;
  const full = join(root, relative);
  mkdirSync(dirname(full), { recursive: true });
  const lines = ["# Fixture decision", "", `- Status: ${options.status}`];
  if (options.claims !== false) lines.push("- Cost claims: yes");
  if (options.archive !== undefined) {
    lines.push(`- Verification archive: ${options.archive}`);
  }
  writeFileSync(full, `${lines.join("\n")}\n`);
  return relative;
}

function run(root?: string) {
  return spawnSync(process.execPath, root ? [SCRIPT, "--root", root] : [SCRIPT], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("accepted-ADR evidence gate", () => {
  it("rejects an accepted ADR with cost claims and no archive reference", () => {
    const root = freshRoot();
    const adr = writeAdr(root, "0100-no-archive.md", { status: "accepted" });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(adr);
  });

  it("lets a proposed ADR with cost claims pass without an archive", () => {
    const root = freshRoot();
    writeAdr(root, "0101-proposed.md", { status: "proposed" });

    expect(run(root).status).toBe(0);
  });

  it("accepts an accepted ADR whose archive reference exists", () => {
    const root = freshRoot();
    mkdirSync(join(root, "docs/benchmarks/2026-01-01-run"), { recursive: true });
    writeAdr(root, "0102-archived.md", {
      status: "accepted",
      archive: "docs/benchmarks/2026-01-01-run/",
    });

    expect(run(root).status).toBe(0);
  });

  it("rejects an archive reference that does not exist and names it", () => {
    const root = freshRoot();
    const adr = writeAdr(root, "0103-dead-ref.md", {
      status: "accepted",
      archive: "docs/benchmarks/absent-run/",
    });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(adr);
    expect(result.stderr).toContain("docs/benchmarks/absent-run/");
  });

  it("ignores an accepted ADR that declares no cost claims", () => {
    const root = freshRoot();
    writeAdr(root, "0104-no-claims.md", { status: "accepted", claims: false });

    expect(run(root).status).toBe(0);
  });

  it("reports only the ADR that needs proposed status", () => {
    const root = freshRoot();
    const bad = writeAdr(root, "0105-bad.md", { status: "accepted" });
    const good = writeAdr(root, "0106-good.md", {
      status: "accepted",
      archive: "docs/benchmarks/2026-01-01-run/",
    });
    mkdirSync(join(root, "docs/benchmarks/2026-01-01-run"), { recursive: true });

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(bad);
    expect(result.stderr).not.toContain(good);
  });

  it("passes on the repository's own ADRs", () => {
    const result = run();

    expect(result.status).toBe(0);
  });
});
