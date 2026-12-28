import {
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectRafTimeoutsSince,
  evaluateEnvironment,
  extractBenchValidity,
  maxLoadavg,
  parseLoadavg,
  parseRafTimeoutsFromMarkdown,
  parseWindowState,
  snapshotReportMtimes,
  summarizeWindowStates,
} from "./environment";

const dirs: string[] = [];
function freshDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("host loadavg", () => {
  it("parses /proc/loadavg fields", () => {
    expect(parseLoadavg("0.13 0.26 0.19 1/1234 5678\n")).toEqual({
      one: 0.13,
      five: 0.26,
      fifteen: 0.19,
    });
  });

  it("rejects malformed or non-numeric loadavg lines", () => {
    expect(parseLoadavg("")).toBeNull();
    expect(parseLoadavg("0.13 0.26")).toBeNull();
    expect(parseLoadavg("a b c")).toBeNull();
  });

  it("combines two samples into the peak reading", () => {
    expect(
      maxLoadavg(
        { one: 1.5, five: 0.4, fifteen: 0.2, cpus: 8 },
        { one: 0.7, five: 2.1, fifteen: 0.9, cpus: 8 },
      ),
    ).toEqual({ one: 1.5, five: 2.1, fifteen: 0.9, cpus: 8 });
    expect(maxLoadavg(null, { one: 1, five: 1, fifteen: 1, cpus: 2 })).toEqual({
      one: 1,
      five: 1,
      fifteen: 1,
      cpus: 2,
    });
  });
});

describe("window visibility/focus samples", () => {
  it("normalizes CDP samples and summarizes hidden/unfocused counts", () => {
    expect(parseWindowState(null)).toBeNull();
    const visibleFocused = parseWindowState({
      visibilityState: "visible",
      hidden: false,
      hasFocus: true,
    })!;
    const visibleUnfocused = parseWindowState({
      visibilityState: "visible",
      hidden: false,
      hasFocus: false,
    })!;
    const hidden = parseWindowState({
      visibilityState: "hidden",
      hidden: true,
      hasFocus: false,
    })!;
    expect(visibleFocused).toEqual({
      visibilityState: "visible",
      hidden: false,
      hasFocus: true,
    });

    const summary = summarizeWindowStates([
      visibleFocused,
      visibleUnfocused,
    ]);
    expect(summary).toEqual({
      samples: 2,
      visibilityStates: ["visible"],
      hiddenSamples: 0,
      unfocusedSamples: 1,
      everHidden: false,
      everUnfocused: true,
    });

    const hiddenSummary = summarizeWindowStates([visibleFocused, hidden]);
    expect(hiddenSummary.everHidden).toBe(true);
    expect(hiddenSummary.hiddenSamples).toBe(1);
    expect(hiddenSummary.visibilityStates).toEqual(["visible", "hidden"]);
  });
});

describe("rAF timeout report parsing", () => {
  it("sums timeouts columns from editor benchmark markdown tables", () => {
    const typing = [
      "# Editor typing",
      "",
      "| profile | scenario | dispatch p95 | timeouts | samples |",
      "|---|---|---:|---:|---:|",
      "| base | normal | 1.20 | 0 | 60 |",
      "| run | normal | 1.30 | 2 | 60 |",
    ].join("\n");
    expect(parseRafTimeoutsFromMarkdown(typing)).toBe(2);

    const layout = [
      "# Layout",
      "",
      "| shape | sizeKB | frame timeouts |",
      "|---|---:|---:|",
      "| prose | 12 | 3 |",
      "| code | 15 | 4 |",
    ].join("\n");
    expect(parseRafTimeoutsFromMarkdown(layout)).toBe(7);
  });

  it("ignores tables without a timeout column and non-table text", () => {
    const markdown = [
      "# Summary",
      "",
      "| phase | p95 |",
      "|---|---:|",
      "| boot | 14 |",
      "| open | 22 |",
      "",
      "timeouts column is absent",
    ].join("\n");
    expect(parseRafTimeoutsFromMarkdown(markdown)).toBe(0);
  });

  it("sums multiple markdown tables in one report", () => {
    const markdown = [
      "| tier | timeouts |",
      "|---|---:|",
      "| a | 1 |",
      "| b | 2 |",
      "",
      "| shape | frame timeouts |",
      "|---|---:|",
      "| c | 3 |",
    ].join("\n");
    expect(parseRafTimeoutsFromMarkdown(markdown)).toBe(6);
  });

  it("collects only fresh/rewritten reports relative to the snapshot", () => {
    const dir = freshDir("bench-env-");
    const past = new Date(Date.now() - 60_000);
    const table = (count: number) =>
      `| tier | timeouts |\n|---|---:|\n| base | ${count} |\n`;

    writeFileSync(join(dir, "ignored.md"), table(7));
    writeFileSync(join(dir, "stale.md"), table(5));
    utimesSync(join(dir, "ignored.md"), past, past);
    utimesSync(join(dir, "stale.md"), past, past);
    const before = snapshotReportMtimes(dir);

    writeFileSync(join(dir, "fresh.md"), table(3));
    writeFileSync(join(dir, "stale.md"), table(2));
    writeFileSync(join(dir, "not-markdown.txt"), table(99));

    expect(collectRafTimeoutsSince(dir, before)).toEqual({
      rafTimeouts: 5,
      sources: ["fresh.md", "stale.md"],
    });
    expect(collectRafTimeoutsSince(join(dir, "missing"), before)).toEqual({
      rafTimeouts: 0,
      sources: [],
    });
  });
});

describe("evaluateEnvironment", () => {
  const focused = summarizeWindowStates([
    { visibilityState: "visible", hidden: false, hasFocus: true },
  ]);

  it("accepts a healthy host, visible focused window, and zero timeouts", () => {
    const env = evaluateEnvironment({
      loadavg: { one: 1.2, five: 1.0, fifteen: 0.9, cpus: 4 },
      window: focused,
      rafTimeouts: 0,
    });
    expect(env.valid).toBe(true);
    expect(env.invalidReasons).toEqual([]);
  });

  it("allows an unfocused but visible window with zero timeouts", () => {
    const window = summarizeWindowStates([
      { visibilityState: "visible", hidden: false, hasFocus: false },
    ]);
    const env = evaluateEnvironment({
      loadavg: { one: 0.5, five: 0.5, fifteen: 0.5, cpus: 4 },
      window,
      rafTimeouts: 0,
    });
    expect(env.valid).toBe(true);
    expect(env.window?.everUnfocused).toBe(true);
  });

  it("flags host load above CPUs x maxLoadPerCpu", () => {
    const env = evaluateEnvironment({
      loadavg: { one: 4.5, five: 3.9, fifteen: 2.1, cpus: 4 },
      window: focused,
      rafTimeouts: 0,
    });
    expect(env.valid).toBe(false);
    expect(env.invalidReasons).toEqual([
      "host-load: 1-min loadavg 4.50 exceeds 4.00 (4 CPUs x 1)",
    ]);

    const relaxed = evaluateEnvironment({
      loadavg: { one: 4.5, five: 3.9, fifteen: 2.1, cpus: 4 },
      window: focused,
      rafTimeouts: 0,
      maxLoadPerCpu: 2,
    });
    expect(relaxed.valid).toBe(true);
  });

  it("flags occluded rAF timeouts and names the report sources", () => {
    const env = evaluateEnvironment({
      loadavg: { one: 0.5, five: 0.5, fifteen: 0.5, cpus: 8 },
      window: focused,
      rafTimeouts: 2,
      rafTimeoutSources: ["bench-editor-typing.md"],
    });
    expect(env.valid).toBe(false);
    expect(env.invalidReasons).toEqual([
      "raf-timeouts: 2 frame timeout(s) recorded (bench-editor-typing.md)",
    ]);
  });

  it("flags a hidden window even without rAF timeouts", () => {
    const window = summarizeWindowStates([
      { visibilityState: "visible", hidden: false, hasFocus: true },
      { visibilityState: "hidden", hidden: true, hasFocus: false },
    ]);
    const env = evaluateEnvironment({
      loadavg: { one: 0.5, five: 0.5, fifteen: 0.5, cpus: 8 },
      window,
      rafTimeouts: 0,
    });
    expect(env.valid).toBe(false);
    expect(env.invalidReasons).toEqual([
      "window-hidden: window was hidden in 1/2 samples",
    ]);
  });

  it("reports every simultaneous invalidating reason", () => {
    const window = summarizeWindowStates([
      { visibilityState: "hidden", hidden: true, hasFocus: false },
    ]);
    const env = evaluateEnvironment({
      loadavg: { one: 10, five: 9, fifteen: 8, cpus: 2 },
      window,
      rafTimeouts: 1,
      rafTimeoutSources: ["bench-editor-layout.md"],
    });
    expect(env.valid).toBe(false);
    expect(env.invalidReasons).toHaveLength(3);
    expect(env.invalidReasons.join("\n")).toContain("host-load");
    expect(env.invalidReasons.join("\n")).toContain("raf-timeouts");
    expect(env.invalidReasons.join("\n")).toContain("window-hidden");
  });
});

describe("extractBenchValidity", () => {
  it("reads top-level validity fields from a result artifact", () => {
    const env = evaluateEnvironment({
      loadavg: { one: 0.2, five: 0.2, fifteen: 0.2, cpus: 8 },
      window: summarizeWindowStates([
        { visibilityState: "visible", hidden: false, hasFocus: true },
      ]),
      rafTimeouts: 0,
    });
    const extracted = extractBenchValidity({
      environment: env,
      valid: false,
      invalidReasons: ["raf-timeouts: 1 frame timeout(s) recorded"],
    });
    expect(extracted).not.toBeNull();
    expect(extracted!.valid).toBe(false);
    expect(extracted!.invalidReasons).toEqual([
      "raf-timeouts: 1 frame timeout(s) recorded",
    ]);
    expect(extracted!.environment?.loadavg?.cpus).toBe(8);
    expect(extractBenchValidity({ label: "no validity" })).toBeNull();
  });
});
