/**
 * commitCapture contract — window bracketing, per-region aggregation, and the
 * one-line trace format. Pure fakes, no React/DOM — the records are exactly
 * what the app's RenderProbe drains from `<Profiler onRender>`.
 */
import { describe, expect, it } from "vitest";
import {
  commitCapture,
  formatCommitSummary,
  type CommitRecord,
} from "../src";

function rec(
  id: string,
  actualDuration: number,
  phase = "update",
  startTime = 0,
  commitTime = 1,
  baseDuration = 0,
): CommitRecord {
  return { id, phase, actualDuration, baseDuration, startTime, commitTime };
}

describe("commitCapture", () => {
  it("is a no-op until a window is open", () => {
    expect(commitCapture.end()).toBeNull();
    commitCapture.commit(rec("panes", 5)); // dropped, no window
    expect(commitCapture.end()).toBeNull();
  });

  it("aggregates commits per region sorted by total, descending", () => {
    commitCapture.begin("open-cold");
    commitCapture.commit(rec("panes", 10, "update", 0, 4));
    commitCapture.commit(rec("dock-left", 6, "update", 1, 5));
    commitCapture.commit(rec("panes", 4, "mount", 3, 9));
    commitCapture.commit(rec("chrome", 8, "update", 2, 8));
    const s = commitCapture.end();
    expect(s?.label).toBe("open-cold");
    expect(s?.commits).toBe(4);
    expect(s?.totalMs).toBe(28);
    expect(s?.spanMs).toBe(9);
    expect(s?.spans.map((sp) => sp.id)).toEqual(["panes", "chrome", "dock-left"]);
    const panes = s?.spans.find((sp) => sp.id === "panes");
    expect(panes).toMatchObject({
      commits: 2,
      mounts: 1,
      updates: 1,
      totalMs: 14,
      maxMs: 10,
    });
  });

  it("end() closes the window; later commits are dropped", () => {
    commitCapture.begin("t");
    commitCapture.commit(rec("panes", 3));
    const s = commitCapture.end();
    commitCapture.commit(rec("panes", 99));
    expect(s?.totalMs).toBe(3);
    expect(commitCapture.end()).toBeNull();
  });

  it("begin() replaces a previous window that was never ended", () => {
    commitCapture.begin("stale");
    commitCapture.commit(rec("panes", 50));
    commitCapture.begin("fresh"); // discards "stale"
    const s = commitCapture.end();
    expect(s?.label).toBe("fresh");
    expect(s?.totalMs).toBe(0);
  });

  it("tracks the memoization headroom via baseDuration", () => {
    commitCapture.begin("t");
    commitCapture.commit(rec("panes", 12, "update", 0, 4, 5));
    const s = commitCapture.end();
    expect(s?.baseMs).toBe(5);
  });
});

describe("formatCommitSummary", () => {
  it("renders the per-region attribution line", () => {
    commitCapture.begin("open-cold");
    commitCapture.commit(rec("panes", 10.24, "update", 0, 4));
    commitCapture.commit(rec("dock-left", 6.3, "update", 1, 5));
    const s = commitCapture.end();
    expect(s && formatCommitSummary(s)).toContain(
      "react 16.5ms ×2 → panes 10.2, dock-left 6.3",
    );
  });

  it("renders a clear line when no probed commit landed in the window", () => {
    commitCapture.begin("t");
    const s = commitCapture.end();
    expect(s && formatCommitSummary(s)).toBe("react 0.0ms ×0 (no probed commits)");
  });
});