import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateFixtureVault,
  serializeManifest,
  VAULT_MANIFEST_FILE,
} from "./fixture-vault";
import { archiveRun, observeReport } from "./run-editor-isolation";
import { ISOLATION_REPORT_FILE, watchedReportPath } from "./report-path";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUTER_BUN = spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim() || "bun";
const dirs: string[] = [];
const freshDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("editor-isolation runner filesystem seam", () => {
  it("observes a report written by a fake application at the derived path", () => {
    const root = freshDir("ei-seam-");
    const env = { TMPDIR: join(root, "tmp") };
    const watched = watchedReportPath(ISOLATION_REPORT_FILE, env);
    mkdirSync(dirname(watched), { recursive: true });
    writeFileSync(watched, "# fake report\n");

    expect(observeReport(watched, 0)).toBe("# fake report\n");
    expect(() => observeReport(watched, Date.now() + 10_000)).toThrowError(/not refreshed/);
  });

  it("reports a missing report instead of treating it as a completed run", () => {
    const root = freshDir("ei-missing-");
    const watched = join(root, "basalt-reports", ISOLATION_REPORT_FILE);
    expect(() => observeReport(watched, 0)).toThrowError(/No report at/);
  });

  it("fails before launch with exit 1 when the override disagrees", () => {
    const root = freshDir("ei-override-");
    const sentinel = join(root, "launched");
    const fakeBinary = join(root, "fake-app");
    writeFileSync(fakeBinary, `#!/bin/sh\ntouch ${sentinel}\n`);
    chmodSync(fakeBinary, 0o755);

    const result = spawnSync(
      "bun",
      [
        join(ROOT, "scripts/bench/run-editor-isolation.ts"),
        "--skip-build",
        "--binary",
        fakeBinary,
        "--out",
        join(root, "archive"),
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          TMPDIR: join(root, "tmp"),
          BASALT_REPORTS_DIR: join(root, "wrong"),
        },
      },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("BASALT_REPORTS_DIR=");
    expect(result.stderr).toContain("unset the override");
    expect(existsSync(sentinel)).toBe(false);
    expect(existsSync(join(root, "archive"))).toBe(false);
  });

  it("passes TMPDIR explicitly to the harness so the app writes to the watched directory", () => {
    const root = freshDir("ei-env-");
    const tmp = join(root, "tmp");
    const bin = join(root, "bin");
    const capture = join(root, "args.txt");
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, "bun"),
      `#!/bin/sh\nprintf '%s\\n' "$@" > "${capture}"\nmkdir -p "$TMPDIR/basalt-reports"\nprintf '# fake report\\n' > "$TMPDIR/basalt-reports/${ISOLATION_REPORT_FILE}"\n`,
    );
    chmodSync(join(bin, "bun"), 0o755);
    writeFileSync(join(root, "fake-app"), "#!/bin/sh\n");
    chmodSync(join(root, "fake-app"), 0o755);

    const result = spawnSync(
      OUTER_BUN,
      [
        join(ROOT, "scripts/bench/run-editor-isolation.ts"),
        "--skip-build",
        "--binary",
        join(root, "fake-app"),
        "--out",
        join(root, "archive"),
        "--label",
        "env-seam",
        "--chrome-arg",
        "--disable-gpu",
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmp },
      },
    );

    expect(result.status).toBe(0);
    const args = readFileSync(capture, "utf8").split("\n");
    expect(args).toContain("--env");
    expect(args).toContain(`TMPDIR=${tmp}`);
    expect(args).toContain("--port");
    expect(args).toContain("--disable-gpu");
    expect(readFileSync(join(root, "archive", ISOLATION_REPORT_FILE), "utf8")).toBe(
      "# fake report\n",
    );
  });

  it("archives verbatim report bytes with the vault manifest", () => {
    const root = freshDir("ei-archive-");
    const watched = join(root, ISOLATION_REPORT_FILE);
    const report = "# editor-isolation\n| tier | dispatch p95 |\n| base | 1.00 |\n";
    writeFileSync(watched, report);
    const manifest = generateFixtureVault(join(root, "vault"), 3);
    const outDir = join(root, "archive");

    archiveRun({ outDir, watchedPath: watched, manifest, reportText: report, label: "seam" });

    expect(readFileSync(join(outDir, ISOLATION_REPORT_FILE), "utf8")).toBe(report);
    expect(readFileSync(join(outDir, VAULT_MANIFEST_FILE), "utf8")).toBe(
      serializeManifest(manifest),
    );
    const run = JSON.parse(readFileSync(join(outDir, "run.json"), "utf8")) as {
      surface: string;
      watchedReportPath: string;
    };
    expect(run.surface).toBe("editor-isolation");
    expect(run.watchedReportPath).toBe(watched);
  });
});
