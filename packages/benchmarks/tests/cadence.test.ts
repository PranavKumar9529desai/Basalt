/**
 * Frame-cadence stabilization — the untimed gate clears transient stalls and
 * keeps persistent ones flagged. Fake probes; no timing assertions.
 */
import { describe, expect, it, vi } from "vitest";
import {
  frame,
  runSurface,
  waitForHealthyCadence,
  type BenchServices,
  type SurfaceSpec,
} from "../src";

const services: BenchServices = {
  openFixtureTab: vi.fn(async () => "fixture.md"),
  deleteFixtureTab: vi.fn(async () => {}),
  openViewTab: vi.fn(async () => "tab:view"),
  openStored: vi.fn(async () => "tab:stored"),
  closeTab: vi.fn(async () => {}),
  writeFixtureFile: vi.fn(async () => "fixture.md"),
};

function sequence(values: number[]): () => number {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0;
}

function spec(): SurfaceSpec<unknown, unknown> {
  return {
    mount: async () => {
      await frame();
      return { mounted: true };
    },
    unmount: async () => {},
    tiers: [{ id: "t1", build: async () => 1 }],
    phases: [{ kind: "mount", id: "open-cold" }],
  };
}

describe("waitForHealthyCadence", () => {
  it("reports stabilization when an early stall clears during the gate", async () => {
    const settle = vi.fn(async () => {});
    const gate = await waitForHealthyCadence(3, {
      probe: sequence([1000, 8]),
      settle,
    });
    expect(gate.healthy).toBe(true);
    expect(gate.stabilized).toBe(true);
    expect(gate.attempts).toBe(2);
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it("keeps a persistent stall unhealthy and reports the last cadence", async () => {
    const gate = await waitForHealthyCadence(3, {
      probe: sequence([1000, 900, 800]),
      settle: async () => {},
    });
    expect(gate.healthy).toBe(false);
    expect(gate.stabilized).toBe(false);
    expect(gate.attempts).toBe(3);
    expect(gate.cadenceMs).toBe(800);
  });

  it("records a failed probe separately from a slow frame", async () => {
    const gate = await waitForHealthyCadence(3, {
      probe: () => {
        throw new Error("probe unavailable");
      },
      settle: async () => {},
    });
    expect(gate.probeFailed).toBe(true);
    expect(gate.cadenceMs).toBeNull();
  });
});

describe("kernel cadence gate", () => {
  it("a transient delay settles without marking the phase contaminated", async () => {
    const run = await runSurface(
      {
        id: "transient",
        name: "Transient",
        load: async () => spec(),
      },
      services,
      {
        warmup: 0,
        reps: 1,
        manageTrace: false,
        environment: {
          probeCadence: sequence([1000, 8]),
          settleCadence: () => {},
        },
      },
    );
    expect(run.failed).toBe(false);
    expect(run.rows[0]?.contaminated).toBeUndefined();
    expect(run.notes.some((note) => note.includes("stabilized"))).toBe(true);
  });

  it("a persistent stall stays contaminated and is excluded from the verdict", async () => {
    const run = await runSurface(
      {
        id: "stalled",
        name: "Stalled",
        load: async () => spec(),
      },
      services,
      {
        warmup: 0,
        reps: 1,
        manageTrace: false,
        environment: {
          probeCadence: () => 1000,
          settleCadence: () => {},
        },
      },
    );
    expect(run.rows[0]?.contaminated).toBe(true);
    const { formatBenchmarkSummary } = await import("../src");
    const md = formatBenchmarkSummary([
      { id: run.id, name: run.name, rows: run.rows, notes: run.notes },
    ]);
    expect(md).toContain("no rows");
    expect(md).toContain("Contaminated rows");
  });
});
