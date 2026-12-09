import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { compareDurations, renderTrendMarkdown } from "./test-durations-trend";
import type { DurationSummary } from "../../test-command";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/bench/test-durations-trend.ts");
const dirs: string[] = [];

const freshDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const summary = (projects: DurationSummary["projects"], extra: object = {}): DurationSummary =>
  ({ schema: 1, form: "full", projects, ...extra }) as DurationSummary;

const BASELINE = summary([
  { name: "desktop", durationMs: 1000, tests: 10 },
  { name: "@workspace/editor", durationMs: 2000, tests: 20 },
  { name: "@workspace/ui", durationMs: 500, tests: 5 },
]);

const CURRENT = summary(
  [
    { name: "desktop", durationMs: 1500, tests: 11 },
    { name: "@workspace/editor", durationMs: 2100, tests: 20 },
    { name: "@workspace/utils", durationMs: 3000, tests: 30 },
  ],
  // The selection section is carried through only to prove the trend
  // comparison reads the durations section and ignores it.
  {
    selection: {
      changedPathCount: 3,
      selectedSuiteCounts: { typescript: 4, rust: 1 },
      diagnostics: [],
    },
  },
);

function writeSummary(dir: string, name: string, value: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}

function trendCli(args: string[]) {
  return spawnSync("bun", [SCRIPT, ...args], { cwd: ROOT, encoding: "utf8" });
}

describe("test durations trend", () => {
  it("computes per-project and total deltas over two fixture summaries", () => {
    const report = compareDurations(BASELINE, CURRENT);

    expect(report.projects).toEqual([
      {
        name: "@workspace/editor",
        status: "changed",
        baselineMs: 2000,
        currentMs: 2100,
        deltaMs: 100,
        deltaPercent: 5,
        testsDelta: 0,
      },
      {
        name: "@workspace/ui",
        status: "removed",
        baselineMs: 500,
        currentMs: null,
        deltaMs: null,
        deltaPercent: null,
        testsDelta: null,
      },
      {
        name: "@workspace/utils",
        status: "added",
        baselineMs: null,
        currentMs: 3000,
        deltaMs: null,
        deltaPercent: null,
        testsDelta: null,
      },
      {
        name: "desktop",
        status: "changed",
        baselineMs: 1000,
        currentMs: 1500,
        deltaMs: 500,
        deltaPercent: 50,
        testsDelta: 1,
      },
    ]);
    expect(report.total).toEqual({
      baselineMs: 3500,
      currentMs: 6600,
      deltaMs: 3100,
      deltaPercent: 88.57,
    });
    expect(report.baseline).toEqual({ form: "full", totalMs: 3500, projectCount: 3 });
    expect(report.current).toEqual({ form: "full", totalMs: 6600, projectCount: 3 });
  });

  it("flags growth beyond the stated tolerance as warnings, never as a failure", () => {
    const report = compareDurations(BASELINE, CURRENT);
    const markdown = renderTrendMarkdown(report);

    expect(report.tolerancePercent).toBe(20);
    expect(report.warnings).toContain(
      "WARNING desktop grew 50.00% (+500ms) beyond 20% tolerance",
    );
    expect(report.warnings).toContain(
      "WARNING total grew 88.57% (+3100ms) beyond 20% tolerance",
    );
    expect(markdown).toContain("WARNING desktop");
    expect(markdown).toContain("tolerance 20%");
    // editor grew 5% (+100ms): under both the percent and the 1000ms floor.
    expect(markdown).not.toContain("WARNING @workspace/editor");
    expect(markdown).toContain("| @workspace/utils | added |");
    expect(markdown).toContain("| @workspace/ui | removed |");
  });

  it("does not warn on a large percent of a tiny baseline", () => {
    const report = compareDurations(
      summary([{ name: "desktop", durationMs: 100, tests: 1 }]),
      summary([{ name: "desktop", durationMs: 190, tests: 1 }]),
    );
    expect(report.warnings).toEqual([]);
  });

  it("CLI writes trend.json and trend.md and still exits 0 when growth breaches tolerance", () => {
    const dir = freshDir("durations-trend-cli-");
    const baselinePath = writeSummary(dir, "baseline.json", BASELINE);
    const currentPath = writeSummary(dir, "current.json", CURRENT);
    const out = join(dir, "out");

    const result = trendCli([
      "--baseline", baselinePath,
      "--current", currentPath,
      "--out", out,
    ]);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const report = JSON.parse(readFileSync(join(out, "trend.json"), "utf8")) as ReturnType<
      typeof compareDurations
    >;
    expect(report.total.deltaPercent).toBe(88.57);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(readFileSync(join(out, "trend.md"), "utf8")).toContain("WARNING desktop");
    // A plain trend run never rewrites the baseline.
    expect(readFileSync(baselinePath, "utf8")).toBe(
      `${JSON.stringify(BASELINE, null, 2)}\n`,
    );
  });

  it("only rewrites the baseline with the explicit --update-baseline flag", () => {
    const dir = freshDir("durations-trend-update-");
    const baselinePath = writeSummary(dir, "baseline.json", BASELINE);
    const currentPath = writeSummary(dir, "current.json", CURRENT);

    const result = trendCli([
      "--baseline", baselinePath,
      "--current", currentPath,
      "--update-baseline",
    ]);

    expect(result.status).toBe(0);
    const updated = JSON.parse(readFileSync(baselinePath, "utf8")) as DurationSummary;
    expect(updated.projects).toEqual(
      [...CURRENT.projects].sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(updated.form).toBe("full");
  });

  it("warns and exits 0 with a report when the current durations file is missing", () => {
    const dir = freshDir("durations-trend-missing-");
    const baselinePath = writeSummary(dir, "baseline.json", BASELINE);
    const out = join(dir, "out");

    const result = trendCli([
      "--baseline", baselinePath,
      "--current", join(dir, "absent.json"),
      "--out", out,
    ]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("WARNING");
    expect(readFileSync(join(out, "trend.md"), "utf8")).toContain("WARNING");
    const report = JSON.parse(readFileSync(join(out, "trend.json"), "utf8")) as {
      warnings: readonly string[];
    };
    expect(report.warnings.join("\n")).toContain("WARNING");
  });

  it("requires explicit --baseline and --current flags", () => {
    const result = trendCli([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--baseline");
  });

  it("rejects the removed --tolerance-percent flag", () => {
    const result = trendCli(["--tolerance-percent", "5"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("unknown flag");
  });

  it("rejects a malformed summary with exit 1 and writes no report", () => {
    const dir = freshDir("durations-trend-malformed-");
    const baselinePath = writeSummary(dir, "baseline.json", BASELINE);
    const currentPath = writeSummary(dir, "current.json", {
      schema: 2,
      form: "full",
      projects: [{ name: "desktop", durationMs: -5, tests: 1 }],
    });
    const out = join(dir, "out");

    const result = trendCli([
      "--baseline", baselinePath,
      "--current", currentPath,
      "--out", out,
    ]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("current");
    expect(existsSync(join(out, "trend.json"))).toBe(false);
  });
});
