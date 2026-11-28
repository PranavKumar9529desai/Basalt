import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { buildScorecard, resultOf } from "./scorecard";
import { ISOLATION_REPORT_FILE } from "./report-path";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/bench/scorecard.ts");
const dirs: string[] = [];

const freshDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

interface Values {
  dispatch: number;
  frame: number;
  builds: number;
  ranges: number;
  docBytes: number;
}

const note = (v: Values, omitDocBytes = false) =>
  `dispatch p95=${v.dispatch.toFixed(2)}ms, frame p95=${v.frame.toFixed(2)}ms, ` +
  `builds/key=${v.builds.toFixed(2)}, ranges/key=${v.ranges.toFixed(1)}, ` +
  (omitDocBytes ? "" : `docBytes/key=${v.docBytes.toFixed(0)}, `) +
  "measures/key=6.20";

function writeRun(dir: string, baseline: Values, probe: Values, scenarios = 16, omitDocBytes = false) {
  mkdirSync(dir, { recursive: true });
  const report = [
    "# Fake harness report",
    "",
    "## Verdict",
    "",
    `⚠️ ${scenarios} scenario(s) exceed 60fps frame budget:`,
    "  - full:1MB prose-type",
    "",
    "---",
    "",
    "| tier | phase | n | mean | p50 | p95 | max | note |",
    "| --- | --- | ---: | --- | --- | --- | --- | --- |",
    `| +live-preview:1MB | prose-type | 25 | 57.80 | 57.80 | 75.50 | 77.60 | ${note(baseline, omitDocBytes)} |`,
    `| base:1MB | prose-type | 25 | 16.70 | 16.70 | 27.30 | 28.30 | ${note(probe, omitDocBytes)} |`,
    "",
  ].join("\n");
  writeFileSync(join(dir, ISOLATION_REPORT_FILE), report);
  return dir;
}

function scorecardCli(args: string[]) {
  return spawnSync("bun", [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("paired falsification scorecard", () => {
  it("archives a trade with min-max ranges over two paired runs", () => {
    const root = freshDir("scorecard-trade-");
    const r1 = writeRun(
      join(root, "r1"),
      { dispatch: 15.7, frame: 75.5, builds: 0.36, ranges: 418.4, docBytes: 24124 },
      { dispatch: 23.5, frame: 27.3, builds: 0, ranges: 0, docBytes: 0 },
    );
    const r2 = writeRun(
      join(root, "r2"),
      { dispatch: 16.1, frame: 70.2, builds: 0.34, ranges: 400, docBytes: 23000 },
      { dispatch: 24, frame: 28.1, builds: 0.01, ranges: 0.5, docBytes: 12 },
    );
    const out = join(root, "archive");

    const result = scorecardCli([
      "--run", r1,
      "--run", r2,
      "--baseline-tier", "+live-preview:1MB",
      "--probe-tier", "base:1MB",
      "--label", "live-preview",
      "--out", out,
    ]);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const json = readFileSync(join(out, "scorecard.json"), "utf8");
    const scorecard = JSON.parse(json) as ReturnType<typeof buildScorecard>;
    expect(scorecard.complete).toBe(true);
    expect(scorecard.surface).toBe("editor-isolation");
    expect(scorecard.baseline.tier).toBe("+live-preview:1MB");
    expect(scorecard.probe.tier).toBe("base:1MB");
    expect(scorecard.baseline.runs).toEqual([r1, r2]);
    expect(scorecard.probe.runs).toEqual([r1, r2]);
    expect(scorecard.metrics.dispatchP95Ms).toEqual({
      baseline: { min: 15.7, max: 16.1 },
      probe: { min: 23.5, max: 24 },
      direction: "worsened",
    });
    expect(scorecard.metrics.frameP95Ms.direction).toBe("improved");
    expect(scorecard.metrics.buildsPerKey.direction).toBe("improved");
    expect(scorecard.metrics.rangesPerKey.direction).toBe("improved");
    expect(scorecard.metrics.docBytesPerKey.direction).toBe("improved");
    expect(scorecard.result).toBe("trade");
    expect(scorecard.gate).toEqual({
      exceededScenariosPerRun: [16, 16],
      verdict: "unchanged",
    });
    expect(scorecard.observations).toHaveLength(2);
    expect(scorecard.observations[1]?.report).toBe(join(r2, ISOLATION_REPORT_FILE));

    const md = readFileSync(join(out, "scorecard.md"), "utf8");
    expect(md).toContain("| dispatch p95 (ms) | 15.70–16.10 | 23.50–24.00 | worsened |");
    expect(md).toContain("| docBytes/key | 23000–24124 | 0–12 | improved |");
    expect(md).toContain("result: trade");
  });

  it("refuses a single run with exit 1 and writes no artifact", () => {
    const root = freshDir("scorecard-single-");
    const r1 = writeRun(
      join(root, "r1"),
      { dispatch: 15.7, frame: 75.5, builds: 0.36, ranges: 418.4, docBytes: 24124 },
      { dispatch: 23.5, frame: 27.3, builds: 0, ranges: 0, docBytes: 0 },
    );
    const out = join(root, "archive");

    const result = scorecardCli([
      "--run", r1,
      "--baseline-tier", "+live-preview:1MB",
      "--probe-tier", "base:1MB",
      "--out", out,
    ]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("at least two runs");
    expect(existsSync(join(out, "scorecard.json"))).toBe(false);
  });

  it("fails when a required per-keystroke metric is absent", () => {
    const root = freshDir("scorecard-metric-");
    const values = { dispatch: 15.7, frame: 75.5, builds: 0.36, ranges: 418.4, docBytes: 24124 };
    const r1 = writeRun(join(root, "r1"), values, values, 16, true);
    const r2 = writeRun(join(root, "r2"), values, values, 16, true);

    const result = scorecardCli([
      "--run", r1,
      "--run", r2,
      "--baseline-tier", "+live-preview:1MB",
      "--probe-tier", "base:1MB",
      "--out", join(root, "archive"),
    ]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("docBytesPerKey");
  });

  it("verifies an archived artifact against the report bytes and detects edits", () => {
    const root = freshDir("scorecard-check-");
    const r1 = writeRun(
      join(root, "r1"),
      { dispatch: 15.7, frame: 75.5, builds: 0.36, ranges: 418.4, docBytes: 24124 },
      { dispatch: 23.5, frame: 27.3, builds: 0, ranges: 0, docBytes: 0 },
    );
    const r2 = writeRun(
      join(root, "r2"),
      { dispatch: 16.1, frame: 70.2, builds: 0.34, ranges: 400, docBytes: 23000 },
      { dispatch: 24, frame: 28.1, builds: 0.01, ranges: 0.5, docBytes: 12 },
    );
    const out = join(root, "archive");
    expect(
      scorecardCli([
        "--run", r1,
        "--run", r2,
        "--baseline-tier", "+live-preview:1MB",
        "--probe-tier", "base:1MB",
        "--out", out,
      ]).status,
    ).toBe(0);

    const artifact = join(out, "scorecard.json");
    expect(scorecardCli(["--check", artifact]).status).toBe(0);

    const report = join(r2, ISOLATION_REPORT_FILE);
    writeFileSync(report, readFileSync(report, "utf8").replace("23000", "99999"));
    const edited = scorecardCli(["--check", artifact]);
    expect(edited.status).toBe(1);
    expect(edited.stderr).toContain("report bytes changed");
  });

  it("flags an unstable harness verdict across runs", () => {
    const root = freshDir("scorecard-gate-");
    const values = { dispatch: 15.7, frame: 75.5, builds: 0.36, ranges: 418.4, docBytes: 24124 };
    const r1 = writeRun(join(root, "r1"), values, values, 16);
    const r2 = writeRun(join(root, "r2"), values, values, 14);
    const scorecard = buildScorecard({
      runs: [r1, r2],
      baselineTier: "+live-preview:1MB",
      probeTier: "base:1MB",
      label: "gate",
    });
    expect(scorecard.gate).toEqual({
      exceededScenariosPerRun: [16, 14],
      verdict: "varied",
    });
  });

  it("classifies uniform directions as improvement or regression", () => {
    expect(resultOf(["improved", "improved", "unchanged", "improved", "improved"])).toBe(
      "improvement",
    );
    expect(resultOf(["worsened", "worsened", "unchanged", "worsened", "worsened"])).toBe(
      "regression",
    );
    expect(resultOf(["mixed", "unchanged", "unchanged", "unchanged", "unchanged"])).toBe(
      "inconclusive",
    );
  });
});
