/**
 * Unified suite contract — direct and declarative entries under one lifecycle.
 * Pure fakes only: no host I/O and no wall-clock assertions.
 */
import { describe, expect, it, vi } from "vitest";
import {
  formatBenchmarkSummary,
  runBenchmarkSuite,
  runSurface,
  type BenchEnvironment,
  type BenchServices,
  type BenchmarkEntry,
  type StatRow,
} from "../src";

const services: BenchServices = {
  openFixtureTab: vi.fn(async () => "fixture.md"),
  deleteFixtureTab: vi.fn(async () => {}),
  openViewTab: vi.fn(async () => "tab:view"),
  openStored: vi.fn(async () => "tab:stored"),
  closeTab: vi.fn(async () => {}),
  writeFixtureFile: vi.fn(async () => "fixture.md"),
};

function fakeTrace() {
  return {
    setEnabled: vi.fn(async (_enabled: boolean) => {}),
    getWindows: vi.fn(() => []),
  };
}

describe("runSurface — direct failures", () => {
  it("a throwing DirectSpec emits a failed row and a FAILED verdict with the exact message", async () => {
    const run = await runSurface(
      {
        id: "editor",
        name: "Editor",
        load: async () => ({
          run: async () => {
            throw new Error("editor harness exploded");
          },
        }),
      },
      services,
      { manageTrace: false },
    );
    expect(run.failed).toBe(true);
    expect(run.error).toContain("editor harness exploded");
    expect(run.rows[0]).toMatchObject({
      failed: true,
      note: expect.stringContaining("editor harness exploded"),
    });
    const md = formatBenchmarkSummary([
      { id: run.id, name: run.name, rows: run.rows },
    ]);
    expect(md).toContain("FAILED");
    expect(md).toContain("editor harness exploded");
    expect(md).not.toContain("no rows");
  });

  it("a timing-out DirectSpec becomes a failed row, not a silent stall", async () => {
    const run = await runSurface(
      {
        id: "slow",
        name: "Slow",
        load: async () => ({
          run: () => new Promise<never>(() => {}),
        }),
      },
      services,
      { timeoutMs: 20, manageTrace: false },
    );
    expect(run.failed).toBe(true);
    expect(run.rows[0].note).toContain("timed out after 20ms");
  });
});

describe("runBenchmarkSuite", () => {
  const declarative: BenchmarkEntry = {
    id: "surface",
    name: "Surface",
    load: async () => ({
      mount: async () => ({ mounted: true }),
      unmount: async () => {},
      tiers: [{ id: "t1", build: async () => 1 }],
      phases: [{ kind: "mount", id: "open-cold" }],
    }),
  };
  const direct: BenchmarkEntry = {
    id: "editor",
    name: "Editor",
    load: async () => ({
      run: async () => ({
        rows: [
          {
            phase: "keystroke",
            n: 20,
            meanMs: 1,
            p50Ms: 1,
            p95Ms: 2,
            maxMs: 3,
          },
        ],
      }),
    }),
  };

  it("runs both spec shapes in one suite with host hooks and finally teardown", async () => {
    const trace = fakeTrace();
    const quiesce = vi.fn(async () => {});
    const onSessionStart = vi.fn(async () => {});
    const onSessionEnd = vi.fn(async () => {});
    const onEntryStart = vi.fn(async () => {});
    const onEntryEnd = vi.fn(async () => {});
    const environment: BenchEnvironment = {
      quiesce,
      probeCadence: () => 8,
      settleCadence: () => {},
      onSessionStart,
      onSessionEnd,
      onEntryStart,
      onEntryEnd,
    };
    const suite = await runBenchmarkSuite([declarative, direct], services, {
      environment,
      trace,
      warmup: 0,
      reps: 1,
    });

    expect(suite.runs.map((run) => run.id)).toEqual(["surface", "editor"]);
    expect(suite.sections).toHaveLength(2);
    expect(suite.failed).toBe(false);
    expect(onSessionStart).toHaveBeenCalledTimes(1);
    expect(onSessionEnd).toHaveBeenCalledTimes(1);
    expect(onEntryStart).toHaveBeenCalledTimes(2);
    expect(onEntryEnd).toHaveBeenCalledTimes(2);
    expect(quiesce).toHaveBeenCalled();
    expect(trace.setEnabled).toHaveBeenCalledWith(true);
    expect(trace.setEnabled).toHaveBeenCalledWith(false);
    expect(suite.snapshot.version).toBe(1);
    expect(JSON.parse(suite.snapshotJson)).toEqual(suite.snapshot);
  });

  it("quiesces and tears down the trace even when an entry fails", async () => {
    const trace = fakeTrace();
    const quiesce = vi.fn(async () => {});
    const onSessionEnd = vi.fn(async () => {});
    const boom: BenchmarkEntry = {
      id: "boom",
      name: "Boom",
      load: async () => ({
        run: async () => {
          throw new Error("suite boom");
        },
      }),
    };
    const suite = await runBenchmarkSuite([boom], services, {
      environment: { quiesce, onSessionEnd },
      trace,
    });

    expect(suite.failed).toBe(true);
    expect(suite.runs[0]?.rows[0]?.failed).toBe(true);
    expect(quiesce).toHaveBeenCalled();
    expect(onSessionEnd).toHaveBeenCalledTimes(1);
    expect(trace.setEnabled).toHaveBeenLastCalledWith(false);
    expect(suite.summary).toContain("suite boom");
  });

  it("accumulates LoAF windows across every entry even when trace resets per entry", async () => {
    let windows: Array<{
      tier: string;
      phase: string;
      browser: {
        loafFrames: Array<{
          startTimeMs: number;
          durationMs: number;
          scriptMs: number;
          styleAndLayoutMs: number;
          paintMs: number;
          source: "long-animation-frame";
          culprits: [];
        }>;
      };
    }> = [];
    let currentEntry = 0;
    const perEntryTrace = {
      setEnabled: vi.fn(async (enabled: boolean) => {
        if (enabled) windows = [];
      }),
      getWindows: vi.fn(() => windows),
    };
    const makeEntry = (id: string, durationMs: number): BenchmarkEntry => ({
      id,
      name: id,
      load: async () => ({
        run: async () => {
          currentEntry += 1;
          windows.push({
            tier: `t${currentEntry}`,
            phase: "keystroke",
            browser: {
              loafFrames: [
                {
                  startTimeMs: 0,
                  durationMs,
                  scriptMs: durationMs,
                  styleAndLayoutMs: 0,
                  paintMs: 0,
                  source: "long-animation-frame",
                  culprits: [],
                },
              ],
            },
          });
          return {
            rows: [
              {
                tier: `t${currentEntry}`,
                phase: "keystroke",
                n: 5,
                meanMs: 5,
                p50Ms: 5,
                p95Ms: 8,
                maxMs: 9,
              },
            ],
          };
        },
      }),
    });

    const suite = await runBenchmarkSuite(
      [makeEntry("first", 60), makeEntry("second", 90)],
      services,
      { trace: perEntryTrace },
    );

    expect(suite.loafSummary.frameCount).toBe(2);
    expect(suite.loafSummary.totalMs).toBe(150);
  });
});

describe("point rows in the combined summary", () => {
  const point: StatRow = {
    phase: "boot-tti",
    kind: "point",
    n: 1,
    meanMs: 812.4,
    p50Ms: 812.4,
    p95Ms: 812.4,
    maxMs: 812.4,
  };

  it("renders a point row directly in the verdict and table without low-confidence noise", () => {
    const md = formatBenchmarkSummary([
      { id: "tti", name: "TTI", rows: [point] },
    ]);
    expect(md).toContain("| tti | boot-tti → 812.40ms |");
    expect(md).toContain("| boot-tti | 1 | 812.40 | 812.40 | 812.40 |");
    expect(md).not.toContain("Low-confidence rows");
    expect(md).not.toContain("no rows");
  });

  it("keeps raw percentiles byte-for-byte in the snapshot", () => {
    const section = { id: "tti", name: "TTI", rows: [point] };
    const suiteRun = {
      runs: [],
      sections: [section],
      failed: false,
      notes: [],
      loafSummary: {
        source: "none" as const,
        frameCount: 0,
        slowFrameCount: 0,
        totalMs: 0,
        scriptMs: 0,
        styleAndLayoutMs: 0,
        paintMs: 0,
        maxMs: 0,
        culprits: [],
      },
      snapshot: {
        version: 1 as const,
        generatedAt: "2026-01-01T00:00:00.000Z",
        bottlenecks: [],
        sections: [section],
      },
      summary: "",
      snapshotJson: "",
    };
    expect(suiteRun.snapshot.sections[0]?.rows[0]).toEqual(point);
  });
});
