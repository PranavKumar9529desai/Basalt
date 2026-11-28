import { describe, expect, it } from "vitest";
import {
  appReportsDir,
  assertReportDirConsistent,
  ISOLATION_REPORT_FILE,
  watchedReportPath,
} from "./report-path";

describe("application report path derivation", () => {
  it("derives the watched path from TMPDIR, matching the app's report dir", () => {
    const env = { TMPDIR: "/tmp/bench-x" };
    expect(appReportsDir(env)).toBe("/tmp/bench-x/basalt-reports");
    expect(watchedReportPath(ISOLATION_REPORT_FILE, env)).toBe(
      "/tmp/bench-x/basalt-reports/bench-editor-isolation.md",
    );
  });

  it("falls back to /tmp when TMPDIR is unset", () => {
    expect(appReportsDir({})).toBe("/tmp/basalt-reports");
  });

  it("accepts an override that points at the derived directory", () => {
    const env = {
      TMPDIR: "/tmp/bench-x",
      BASALT_REPORTS_DIR: "/tmp/bench-x/basalt-reports/",
    };
    expect(assertReportDirConsistent(env)).toBe("/tmp/bench-x/basalt-reports");
  });

  it("rejects a conflicting override with an actionable message", () => {
    const env = { TMPDIR: "/tmp/bench-x", BASALT_REPORTS_DIR: "/tmp/wrong" };
    expect(() => assertReportDirConsistent(env)).toThrowError(/BASALT_REPORTS_DIR=\/tmp\/wrong/);
    expect(() => assertReportDirConsistent(env)).toThrowError(/unset the override/);
  });
});
