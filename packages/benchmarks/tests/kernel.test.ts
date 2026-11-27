/**
 * Kernel contract tests — the restoration staircase, mount-phase
 * choreography, error containment, timing modes. Pure fakes, zero host I/O.
 */
import { describe, expect, it, vi } from "vitest";
import { frame, type BenchServices, type StatRow } from "../src";
import {
  runSurface,
  validateSpec,
  type MountHook,
  type SurfaceSpec,
} from "../src";

const services: BenchServices = {
  openFixtureTab: vi.fn(
    async (_name: string, _content: string) => "fixture.md",
  ),
  deleteFixtureTab: vi.fn(async () => {}),
  openViewTab: vi.fn(
    async (_leafType: string, _title: string) => "tab:view://x",
  ),
  openStored: vi.fn(async (_path: string) => "tab:stored"),
  closeTab: vi.fn(async () => {}),
  writeFixtureFile: vi.fn(
    async (_name: string, _content: string) => "fixture.md",
  ),
};

function entry(spec: SurfaceSpec<unknown, unknown>) {
  return {
    id: "test",
    name: "Test",
    load: async () => spec,
  };
}

function spec(
  overrides: Partial<SurfaceSpec<unknown, unknown>> = {},
): SurfaceSpec<unknown, unknown> {
  return {
    mount: vi.fn(async () => {
      await frame();
      return { mounted: true };
    }),
    unmount: vi.fn(async () => {}),
    tiers: [{ id: "t1", build: async () => ({ n: 10 }) }],
    phases: [{ kind: "mount", id: "open-cold" }],
    ...overrides,
  };
}

describe("runSurface — mount phase", () => {
  it("runs warmup + measured reps and reports paint stats", async () => {
    const s = spec();
    const run = await runSurface(entry(s), services, { warmup: 2, reps: 5 });
    expect(run.failed).toBe(false);
    expect(vi.mocked(s.mount).mock.calls).toHaveLength(7);
    const row = run.rows[0];
    expect(row).toMatchObject({ tier: "t1", phase: "open-cold", n: 5 });
    expect(row.meanMs).toBeGreaterThanOrEqual(0);
  });

  it("unmounts between reps before closing tabs and leaves the leaf mounted after the last rep", async () => {
    const order: string[] = [];
    const customServices: BenchServices = {
      ...services,
      closeTab: vi.fn(async () => {
        order.push("closeTab");
      }),
    };
    const s = spec({
      mount: vi.fn(async (h: MountHook) => {
        await h.openStored("doc.md");
        await frame();
        return { mounted: true };
      }),
      unmount: vi.fn(async () => {
        order.push("unmount");
      }),
      phases: [
        { kind: "mount", id: "open-cold", warmup: 1, reps: 2 },
        { id: "poke", run: () => {} },
      ],
    });
    const run = await runSurface(entry(s), customServices, { warmup: 5, reps: 5 });
    expect(run.failed).toBe(false);
    // per-phase warmup: 1 + reps: 2 = 3 mounts total, overriding global 5+5
    expect(vi.mocked(s.mount).mock.calls).toHaveLength(3);
    expect(vi.mocked(s.unmount).mock.calls).toHaveLength(3);
    expect(order).toEqual([
      "unmount",
      "closeTab",
      "unmount",
      "closeTab",
      "unmount",
      "closeTab",
    ]);
    expect(run.rows.map((r) => r.phase)).toEqual(["open-cold", "poke"]);
  });
});

describe("runSurface — restoration staircase", () => {
  it("unmount + deleteFixtureTab + closeTab always run, even after a phase throws", async () => {
    const s = spec({
      mount: vi.fn(async (h: MountHook, _fixture: unknown) => {
        await h.openFixtureTab("fixture.md", "content");
        await h.openViewTab("graph", "Graph");
        await frame();
        return { open: true };
      }),
      unmount: vi.fn(async () => {}),
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "explode",
          run: () => {
            throw new Error("boom");
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 2 });
    expect(run.failed).toBe(true);
    expect(run.error).toContain("boom");
    const errRow = run.rows[run.rows.length - 1];
    expect(errRow.note).toContain("ERROR: boom");
    // staircase ran: leaf unmounted, fixture deleted, view tab closed —
    // per-rep cleanup (2 reps' worth) + the final tier restore
    expect(s.unmount).toHaveBeenCalled();
    expect(services.deleteFixtureTab).toHaveBeenCalledWith("fixture.md");
    expect(services.closeTab).toHaveBeenCalledWith("tab:view://x");
  });

  it("deletes each mount rep's fixture between reps (fresh cold open)", async () => {
    services.deleteFixtureTab.mockClear();
    const s = spec({
      mount: vi.fn(async (h: MountHook) => {
        await h.openFixtureTab("fixture.md", "content");
        await frame();
        return { open: true };
      }),
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 2 });
    // 3 mounts → 2 per-rep deletes + 1 final tier restore = 3
    expect(run.failed).toBe(false);
    expect(vi.mocked(services.deleteFixtureTab)).toHaveBeenCalledTimes(3);
    // writeFixtureFile resources are tier-lifetime: NOT deleted between reps,
    // only at tier restore.
    services.writeFixtureFile.mockClear();
    services.deleteFixtureTab.mockClear();
    const s2 = spec({
      mount: vi.fn(async (h: MountHook) => {
        await h.writeFixtureFile("fixture.md", "content");
        await frame();
        return { open: true };
      }),
    });
    const run2 = await runSurface(entry(s2), services, { warmup: 1, reps: 2 });
    expect(run2.failed).toBe(false);
    expect(services.writeFixtureFile).toHaveBeenCalledTimes(3);
    expect(services.deleteFixtureTab).toHaveBeenCalledTimes(3); // tier end only — no between-rep deletes (that would be 5)
  });

  it("openStored closes the tab per rep but never deletes the underlying file", async () => {
    services.closeTab.mockClear();
    services.deleteFixtureTab.mockClear();
    const s = spec({
      mount: vi.fn(async (h: MountHook) => {
        await h.writeFixtureFile("stored.md", "content");
        await h.openStored("stored.md", {
          viewType: "markdown",
          title: "stored",
        });
        await frame();
        return { open: true };
      }),
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 2 });
    expect(run.failed).toBe(false);
    // 3 mounts → 2 per-rep tab closes + 1 tier-end close; openStored never
    // routes through deleteFixtureTab — the underlying fixture file is the
    // caller's resource, tracked separately via writeFixtureFile.
    expect(vi.mocked(services.closeTab)).toHaveBeenCalledTimes(3);
    expect(vi.mocked(services.closeTab)).toHaveBeenCalledWith("tab:stored");
    expect(vi.mocked(services.deleteFixtureTab)).not.toHaveBeenCalledWith(
      "stored.md",
    );
  });

  it("watchdog: a mount that never resolves becomes an ERROR row (no infinite stall)", async () => {
    const s = spec({
      mount: vi.fn(async () => new Promise<never>(() => {})),
    });
    const run = await runSurface(entry(s), services, {
      warmup: 1,
      reps: 1,
      timeoutMs: 20,
    });
    expect(run.failed).toBe(true);
    expect(run.error).toContain("timed out after 20ms");
    expect(run.rows[0].note).toContain("timed out");
    expect(vi.mocked(s.unmount)).toHaveBeenCalledTimes(0); // never mounted
  });
  it("unmount failures accumulate to notes without masking the run", async () => {
    const s = spec({
      unmount: vi.fn(async () => {
        throw new Error("unmount failure");
      }),
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 1 });
    expect(run.failed).toBe(false); // unmount is not a measured path
    expect(run.notes.some((n) => n.includes("unmount failure"))).toBe(true);
  });

  it("fail-fast: a tier failure skips remaining tiers", async () => {
    const s = spec({
      tiers: [
        { id: "t1", build: async () => 1 },
        { id: "t2", build: async () => 2 },
      ],
      phases: [
        {
          id: "explode",
          run: () => {
            throw new Error("boom");
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 1 });
    expect(run.rows.map((r) => r.tier)).toEqual(["t1"]);
    expect(run.failed).toBe(true);
  });

  it("settles between tiers: t1 finishes (tier-end) before t2 starts, in order", async () => {
    const events: string[] = [];
    const s = spec({
      tiers: [
        { id: "t1", build: async () => 1 },
        { id: "t2", build: async () => 2 },
      ],
    });
    const run = await runSurface(entry(s), services, {
      warmup: 1,
      reps: 1,
      onProgress: (u) => {
        if (u.event === "tier-start" || u.event === "tier-end") {
          events.push(`${u.event}:${u.tier}`);
        }
      },
    });
    expect(run.failed).toBe(false);
    expect(events).toEqual([
      "tier-start:t1",
      "tier-end:t1",
      "tier-start:t2",
      "tier-end:t2",
    ]);
    expect(run.rows.map((r) => r.tier)).toEqual(["t1", "t2"]);
    // Every tier's rows carry the phase kind the summary verdict uses.
    expect(
      run.rows.every((r) => r.kind === "mount" || r.kind === "interaction"),
    ).toBe(true);
  });

  it("a throwing mount also runs the staircase (unmount skipped, files closed)", async () => {
    const s = spec({
      mount: vi.fn(async (h: import("../src").MountHook, _fixture: unknown) => {
        await h.openFixtureTab("fixture.md", "content");
        await h.openViewTab("graph", "Graph");
        throw new Error("mount failed");
      }),
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 1 });
    expect(run.failed).toBe(true);
    expect(run.rows[0].note).toContain("ERROR: mount failed");
    expect(services.deleteFixtureTab).toHaveBeenCalledWith("fixture.md");
  });
});

describe("runSurface — interaction timing", () => {
  it("sync phases get commit+paint rows", async () => {
    let calls = 0;
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "sync",
          run: () => {
            calls += 1;
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 3 });
    const row = run.rows[1];
    expect(row.commitP50Ms).toBeTypeOf("number");
    expect(row.n).toBe(3);
    expect(calls).toBe(4); // 1 warmup + 3 reps
  });

  it("async phases get paint-only rows and await the effect frame", async () => {
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "async",
          run: async () => {
            await frame();
            await frame();
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 3 });
    const row = run.rows[1];
    expect(row.commitP50Ms).toBeUndefined();
    expect(row.meanMs).toBeGreaterThanOrEqual(0);
    expect(row.n).toBe(3);
  });

  it("rep index is deterministic across warmup+reps", async () => {
    const idx: number[] = [];
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "snap",
          run: (ctx) => {
            idx.push(ctx.i);
          },
        },
      ],
    });
    await runSurface(entry(s), services, { warmup: 3, reps: 2 });
    expect(idx).toEqual([0, 1, 2, 3, 4]);
  });

  it("excludes warmup reps from the measured stats", async () => {
    // Measured reps busy-wait ~25ms; warmup reps do nothing. A warmup leak
    // would drag the mean to ~10ms; exclusion keeps it near 25ms.
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "busy",
          run: (ctx) => {
            if (ctx.i < 8) return;
            const t0 = performance.now();
            while (performance.now() - t0 < 25) {
              /* busy */
            }
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 8, reps: 5 });
    const row = run.rows[1];
    expect(row.n).toBe(5);
    expect(row.meanMs).toBeGreaterThan(15);
  });

  it("samples the full async dispatch window start-to-finish", async () => {
    // The dispatch runs INSIDE the timer (stepAsync receives the run thunk),
    // so an async phase's real duration is measured — not just a trailing
    // frame after a promise that already started before timing.
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "async",
          run: async () => {
            await new Promise((r) => setTimeout(r, 30));
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services, { warmup: 1, reps: 3 });
    const row = run.rows[1];
    expect(row.commitP50Ms).toBeUndefined();
    expect(row.meanMs).toBeGreaterThan(20);
  });

  it("honors spec.reps as the default when no per-phase or option override exists", async () => {
    let calls = 0;
    const s = spec({
      reps: 3,
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "sync",
          run: () => {
            calls += 1;
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services);
    const row = run.rows[1];
    expect(row.n).toBe(3);
    expect(calls).toBe(2 + 3); // default warmup 2, spec.reps 3
  });
});

describe("runSurface — per-rep reset, settle gaps, progress", () => {
  it("resets the leaf to its baseline before every interaction rep (untimed)", async () => {
    const resets: number[] = [];
    let runs = 0;
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "install",
          run: () => {
            runs += 1;
          },
          reset: (ctx) => {
            resets.push(ctx.i);
          },
        },
      ],
    });
    await runSurface(entry(s), services, { warmup: 1, reps: 2 });
    // One reset per rep, in rep order — every measured sample starts from
    // the same baseline (no cumulative leaf mutation across reps).
    expect(resets).toEqual([0, 1, 2]);
    expect(runs).toBe(3);
  });

  it("settleMs paces reps without being measured", async () => {
    const startedAt: number[] = [];
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        {
          id: "keystroke",
          settleMs: 30,
          run: () => {
            startedAt.push(performance.now());
          },
        },
      ],
    });
    await runSurface(entry(s), services, { warmup: 1, reps: 2 });
    const gaps = startedAt.slice(1).map((t, i) => t - startedAt[i]);
    expect(gaps.every((g) => g >= 25)).toBe(true);
  });

  it("emits progress events: tier/phase starts, per rep, phase-end with row", async () => {
    const events: Array<{
      event: string;
      tier: string;
      phase?: string;
      rep?: number;
      row?: boolean;
    }> = [];
    const s = spec({
      phases: [
        { kind: "mount", id: "open-cold" },
        { id: "poke", run: () => {} },
      ],
    });
    await runSurface(entry(s), services, {
      warmup: 1,
      reps: 2,
      onProgress: (u) =>
        events.push({
          event: u.event,
          tier: u.tier,
          phase: u.phase,
          rep: u.rep,
          row: u.row !== undefined,
        }),
    });
    const kinds = events.map((e) => e.event);
    expect(kinds[0]).toBe("tier-start");
    expect(kinds).toContain("phase-start");
    expect(kinds.filter((k) => k === "rep")).toHaveLength(6); // 3 reps × 2 phases
    const phaseEnds = events.filter((e) => e.event === "phase-end");
    expect(phaseEnds).toHaveLength(2);
    expect(phaseEnds[1].phase).toBe("poke");
    expect(phaseEnds[1].row).toBe(true);
    expect(events[events.length - 1].event).toBe("tier-end");
  });
});

describe("runSurface — direct", () => {
  it("direct entries fold procedural rows into a run", async () => {
    const run = await runSurface(
      {
        id: "editor",
        name: "Editor",
        load: async () => ({
          run: async () => ({
            rows: [
              {
                phase: "keystroke",
                n: 5,
                meanMs: 1,
                p50Ms: 1,
                p95Ms: 2,
                maxMs: 3,
              },
            ],
            notes: ["typed 100 chars"],
          }),
        }),
      },
      services,
    );
    expect(run.failed).toBe(false);
    expect(run.rows[0].phase).toBe("keystroke");
    expect(run.notes).toEqual(["typed 100 chars"]);
  });
});

describe("validateSpec", () => {
  const base: SurfaceSpec<unknown, unknown> = {
    mount: async () => ({}),
    unmount: async () => {},
    tiers: [{ id: "t1", build: async () => ({}) }],
    phases: [{ id: "poke", run: () => {} }],
  };

  it("rejects interaction before mount", () => {
    expect(() =>
      validateSpec({
        ...base,
        phases: [
          { id: "poke", run: () => {} },
          { kind: "mount", id: "open" },
        ],
      }),
    ).toThrow(/must precede/);
  });

  it("rejects duplicate phase ids", () => {
    expect(() =>
      validateSpec({
        ...base,
        phases: [
          { id: "poke", run: () => {} },
          { id: "poke", run: () => {} },
        ],
      }),
    ).toThrow(/unique/);
  });

  it("rejects duplicate tier ids and empty tiers", () => {
    expect(() =>
      validateSpec({
        ...base,
        tiers: [
          { id: "t1", build: async () => ({}) },
          { id: "t1", build: async () => ({}) },
        ],
      }),
    ).toThrow(/unique/);
    expect(() => validateSpec({ ...base, tiers: [] })).toThrow(
      /at least one tier/,
    );
  });

  it("accepts a mount-only spec", () => {
    expect(() =>
      validateSpec({ ...base, phases: [{ kind: "mount", id: "open-cold" }] }),
    ).not.toThrow();
  });
});

describe("runSurface — spec validation is wired in", () => {
  it("a malformed loaded spec becomes a failed run, not a thrown escape", async () => {
    const run = await runSurface(
      {
        id: "bad",
        name: "Bad",
        load: async () => ({
          mount: async () => ({}),
          unmount: async () => {},
          tiers: [
            { id: "dup", build: async () => ({}) },
            { id: "dup", build: async () => ({}) },
          ],
          phases: [{ kind: "mount", id: "open" }],
        }),
      },
      services,
    );
    expect(run.failed).toBe(true);
    expect(run.error).toContain("tier ids must be unique");
    expect(run.rows[0]).toMatchObject({
      failed: true,
      tier: "bad",
      note: expect.stringContaining("tier ids must be unique"),
    });
  });
});

describe("stepAsync rows stay within StatRow shape", () => {
  it("error rows carry ERROR in note and zero stats", async () => {
    const s = spec({
      tiers: [
        {
          id: "t1",
          build: async () => {
            throw new Error("build fail");
          },
        },
      ],
    });
    const run = await runSurface(entry(s), services);
    const row: StatRow = run.rows[0];
    expect(row.tier).toBe("t1");
    expect(row.phase).toBe("build");
    expect(row.note).toContain("ERROR: build fail");
  });
});
