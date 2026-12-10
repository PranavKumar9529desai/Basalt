/**
 * The benchmark kernel — one implementation behind every surface.
 *
 * (ADR-045) The deep module: tier×phase iteration, warmup/reps, timing
 * physics (sync step / async stepAsync), per-phase error containment, and
 * the restoration staircase — all guaranteed, none of it visible to the
 * surface author, all of it unit-tested against fake specs and services.
 *
 * Restoration staircase invariant (every run, every tier):
 *   load → validate → run (latch: exactly one run at a time)
 *   per tier:
 *     mount phase: reps of { unmount → settle → TIMED mount → settle }
 *     interaction phases: warmup reps then TIMED reps (sync `step` commit
 *       + paint; async `stepAsync` paint-only)
 *     ─ TIER finally: unmount(leaf) → deleteFixtureTab(each opened path)
 *       → closeTab(each opened tab) → quiesce — guarded, errors accumulate
 *       to notes, without masking the measurement
 * Every resource a mount opens is tracked by the wrapped MountHook, so a
 * throwing phase cannot strand a fixture tab or a vault file.
 */
import {
  collectStats,
  frame,
  measureFrameCadence,
  settle,
  step,
  type StatRow,
} from "./harness";
import { attachLoafTelemetry } from "./loaf";
import {
  quiesceSafely,
  waitForHealthyCadence,
  withEntryLifecycle,
  withTimeout,
  type CadenceProbe,
} from "./lifecycle";
import { benchTrace } from "./openTrace";
import { CONTAMINATED_PREFIX } from "./format";
import {
  isMountPhase,
  type BenchServices,
  type BenchmarkEntry,
  type DirectSpec,
  type MountHook,
  type PhaseCtx,
  type ProgressUpdate,
  type RunOptions,
  type SurfaceRun,
  type SurfaceSpec,
} from "./spec";

export { measureFrameCadence };

// Fast defaults: 26 iterations/phase (6 warmup + 20) made dev:bench:all grind
// for minutes on the heavy surfaces (graph cold-open ~3.3s × 26). 10 (2+8)
// keeps p95 indicative while cutting wall time ~2.6×.
const DEFAULT_WARMUP = 2;
const DEFAULT_REPS = 8;
const DEFAULT_TIMEOUT_MS = 120_000;

/** Validate the spec once, before any side effect. */
export function validateSpec(spec: SurfaceSpec<unknown, unknown>): void {
  if (typeof spec.mount !== "function" || typeof spec.unmount !== "function") {
    throw new Error("[benchmarks] spec must declare mount() and unmount()");
  }
  if (spec.tiers.length === 0 || spec.phases.length === 0) {
    throw new Error(
      "[benchmarks] spec must declare at least one tier and phase",
    );
  }
  const tierIds = new Set<string>();
  for (const t of spec.tiers) {
    if (!t.id || tierIds.has(t.id)) {
      throw new Error(
        `[benchmarks] tier ids must be unique, non-empty; got "${t.id}"`,
      );
    }
    tierIds.add(t.id);
  }
  const seen = new Set<string>();
  let interactionSeen = false;
  for (const p of spec.phases) {
    if (!p.id || seen.has(p.id)) {
      throw new Error(
        `[benchmarks] phase ids must be unique, non-empty; got "${p.id}"`,
      );
    }
    seen.add(p.id);
    if (p.reps !== undefined && p.reps < 1) {
      throw new Error(`[benchmarks] phase "${p.id}" reps must be ≥ 1`);
    }
    if (isMountPhase(p)) {
      if (interactionSeen) {
        throw new Error(
          `[benchmarks] mount phase "${p.id}" must precede all interaction phases`,
        );
      }
    } else {
      interactionSeen = true;
      if (typeof p.run !== "function") {
        throw new Error(`[benchmarks] phase "${p.id}" must declare run()`);
      }
    }
  }
}

/** Run one entry through the kernel — the app-layer command's sole handoff.
 *
 *  Direct and declarative specs share the same lifecycle wrapper: watchdog,
 *  entry hooks, host quiescence, and trace teardown in finally. */
export async function runSurface(
  entry: BenchmarkEntry,
  services: BenchServices,
  opts: RunOptions = {},
): Promise<SurfaceRun> {
  const trace = opts.trace ?? (opts.manageTrace === false ? undefined : benchTrace);
  const lifecycleOptions = { ...opts, trace };
  try {
    const { value, notes } = await withEntryLifecycle(
      entry,
      lifecycleOptions,
      () => executeEntry(entry, services, opts, trace),
    );
    if (!value) {
      return failedRun(entry, "entry produced no result", notes);
    }
    return { ...value, notes: [...value.notes, ...notes] };
  } catch (err) {
    return failedRun(entry, message(err));
  }
}

async function executeEntry(
  entry: BenchmarkEntry,
  services: BenchServices,
  opts: RunOptions,
  trace: RunOptions["trace"],
): Promise<SurfaceRun> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let loaded: DirectSpec | SurfaceSpec<unknown, unknown>;
  try {
    loaded = await withTimeout(
      Promise.resolve(entry.load()),
      timeoutMs,
      `entry "${entry.id}" load`,
    );
  } catch (err) {
    return failedRun(entry, message(err));
  }

  // Read windows after execution: LoAF attribution belongs to the frames that
  // just ran, not to a previous entry's trace.
  const currentWindows = () => trace?.getWindows?.() ?? [];
  if ("run" in loaded) {
    try {
      const { rows, notes } = await withTimeout(
        Promise.resolve(loaded.run()),
        loaded.timeoutMs ?? timeoutMs,
        `direct "${entry.id}"`,
      );
      return {
        id: entry.id,
        name: entry.name,
        rows: attachLoafTelemetry(rows, currentWindows()),
        notes: notes ?? [],
        failed: rows.some((r) => r.failed),
      };
    } catch (err) {
      return failedRun(entry, message(err), [], "direct", currentWindows());
    }
  }

  try {
    validateSpec(loaded);
  } catch (err) {
    return failedRun(entry, message(err));
  }
  return runSurfaceSpec(entry, loaded, opts, services, currentWindows);
}

function failedRun(
  entry: BenchEntryView,
  error: string,
  notes: string[] = [],
  phase = "run",
  windows: readonly import("./loaf").LoafWindowLike[] = [],
): SurfaceRun {
  return {
    id: entry.id,
    name: entry.name,
    rows: attachLoafTelemetry([errorRow(entry.id, phase, error)], windows),
    notes,
    failed: true,
    error,
  };
}

interface BenchEntryView {
  id: string;
  name: string;
}

async function runSurfaceSpec(
  entry: BenchmarkEntry,
  spec: SurfaceSpec<unknown, unknown>,
  opts: RunOptions,
  services: BenchServices,
  currentWindows: () => readonly import("./loaf").LoafWindowLike[],
): Promise<SurfaceRun> {
  const emit = opts.onProgress ?? (() => {});
  const warmup = opts.warmup ?? DEFAULT_WARMUP;
  // Precedence: per-phase reps → run option → spec.reps → default.
  const reps = opts.reps ?? spec.reps ?? DEFAULT_REPS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const environment = opts.environment;
  const probe: CadenceProbe | undefined = environment?.probeCadence
    ? (samples) => environment.probeCadence?.(samples) ?? null
    : undefined;
  const gate = async () =>
    waitForHealthyCadence(3, {
      ...(probe ? { probe } : {}),
      ...(environment?.settleCadence
        ? { settle: () => environment.settleCadence?.() }
        : {}),
    });
  const rows: StatRow[] = [];
  const notes: string[] = [];
  let failed = false;
  let failure: string | undefined;
  let leaf: unknown;

  // Precondition is checked per PHASE, not once per surface: Chromium clamps a
  // window that loses foreground to ~1 fps mid-run, so a healthy start says
  // nothing about the phases after it.
  const surfaceCadence = await gate();
  if (surfaceCadence.probeFailed) {
    notes.push("frame cadence probe failed; contamination checks skipped");
  } else if (!surfaceCadence.healthy && surfaceCadence.cadenceMs !== null) {
    notes.push(
      `${CONTAMINATED_PREFIX}${surfaceCadence.cadenceMs.toFixed(0)}ms — ` +
        "numbers measure the host, not the app; keep the window focused and on top",
    );
  } else if (surfaceCadence.stabilized) {
    notes.push(
      `frame cadence stabilized after ${surfaceCadence.attempts} probes`,
    );
  }

  let tiersToRun = spec.tiers;
  if (opts.tierFilter && opts.tierFilter.length > 0) {
    const requested = new Set<string>(opts.tierFilter);
    const known = new Set(spec.tiers.map((t) => t.id));
    const unknown = [...requested].filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(
        `[benchmarks] unknown tierFilter id(s) for ${entry.id}: ${unknown.join(", ")}`,
      );
    }
    tiersToRun = spec.tiers.filter((t) => requested.has(t.id));
  }

  for (const tier of tiersToRun) {
    emit({ event: "tier-start", tier: tier.id });
    const opened: OpenedResources = {
      paths: [],
      tabIds: [],
      files: [],
    };
    let fixture: unknown;
    try {
      fixture = await withTimeout(
        Promise.resolve(tier.build()),
        timeoutMs,
        `tier "${tier.id}" build`,
      );

      const hook: MountHook = {
        openFixtureTab: async (name, content) => {
          const path = await services.openFixtureTab(name, content);
          opened.paths.push(path);
          return path;
        },
        openViewTab: async (leafType, title) => {
          const tabId = await services.openViewTab(leafType, title);
          opened.tabIds.push(tabId);
          return tabId;
        },
        // Open an EXISTING fixture file (creation was the fixture stanza's, so
        // its cost stays out of the timed window). Tab is closed between mount
        // reps + at tier end; the file (a writeFixtureFile resource, tracked in
        // opened.files) is deleted once per tier, not per rep.
        openStored: async (path, hookOpts) => {
          const tabId = await services.openStored(path, hookOpts);
          opened.tabIds.push(tabId);
          return tabId;
        },
        closeTab: (tabId) => services.closeTab(tabId),
        writeFixtureFile: async (name, content) => {
          const path = await services.writeFixtureFile(name, content);
          opened.files.push(path);
          return path;
        },
      };
      const ctx: PhaseCtx<unknown, unknown> = {
        leaf: undefined,
        fixture,
        i: 0,
      };

      for (const phase of spec.phases) {
        emit({ event: "phase-start", tier: tier.id, phase: phase.id });
        try {
          const phaseWarmup = phase.warmup ?? warmup;
          const phaseReps = phase.reps ?? reps;
          // Cadence right before the phase: a transient delay clears inside the
          // stabilization gate; a persistent stall marks the row contaminated.
          const phaseCadence = await gate();
          let row: StatRow;
          if (isMountPhase(phase)) {
            const outcome = await runMountPhase(
              spec,
              phase,
              tier,
              ctx,
              hook,
              opened,
              services,
              phaseWarmup,
              phaseReps,
              notes,
              emit,
              timeoutMs,
            );
            leaf = outcome.leaf;
            row = outcome.row;
          } else {
            row = await runInteractionPhase(
              phase,
              tier,
              ctx,
              phaseWarmup,
              phaseReps,
              emit,
              timeoutMs,
            );
          }
          if (
            !phaseCadence.probeFailed &&
            !phaseCadence.healthy &&
            phaseCadence.cadenceMs !== null
          ) {
            row.contaminated = true;
            row.note = `${
              row.note ? `${row.note} — ` : ""
            }CONTAMINATED: frame cadence ${phaseCadence.cadenceMs.toFixed(0)}ms`;
          }
          rows.push(row);
        } catch (err) {
          failed = true;
          failure = message(err);
          rows.push(errorRow(tier.id, phase.id, message(err), phase.budgetMs));
          break; // fail-fast: remaining phases AND tiers skipped
        }
      }
      ctx.leaf = leaf;
    } catch (err) {
      failed = true;
      failure = message(err);
      rows.push(errorRow(tier.id, "build", message(err)));
    } finally {
      // Tier restoration staircase — guarded; errors accumulate, never mask.
      try {
        if (leaf !== undefined) {
          try {
            await withTimeout(
              Promise.resolve(spec.unmount(leaf)),
              timeoutMs,
              `unmount (tier "${tier.id}")`,
            );
          } catch (err) {
            notes.push(`unmount (tier "${tier.id}"): ${message(err)}`);
          }
          leaf = undefined;
        }
        for (const path of opened.paths) {
          try {
            await services.deleteFixtureTab(path);
          } catch (err) {
            notes.push(`deleteFixtureTab "${path}": ${message(err)}`);
          }
        }
        for (const path of opened.files) {
          try {
            await services.deleteFixtureTab(path);
          } catch (err) {
            notes.push(`deleteFixtureTab "${path}": ${message(err)}`);
          }
        }
        for (const tabId of opened.tabIds) {
          try {
            await services.closeTab(tabId);
          } catch (err) {
            notes.push(`closeTab "${tabId}": ${message(err)}`);
          }
        }
      } finally {
        await quiesceSafely(environment, "tier", notes);
      }
    }
    emit({ event: "tier-end", tier: tier.id });
    if (failed) break;
    // Let React's post-unmount passive effects flush before the next tier's
    // build churn. NOT timed.
    await settle();
  }

  return {
    id: entry.id,
    name: entry.name,
    rows: attachLoafTelemetry(rows, currentWindows()),
    notes,
    failed,
    ...(failure ? { error: failure } : {}),
  };
}

interface OpenedResources {
  paths: string[];
  tabIds: string[];
  files: string[];
}

interface MountOutcome {
  leaf: unknown;
  row: StatRow;
}

async function runMountPhase(
  spec: SurfaceSpec<unknown, unknown>,
  phase: {
    id: string;
    note?: string;
    warmup?: number;
    reps?: number;
    budgetMs?: number;
  },
  tier: { id: string },
  ctx: PhaseCtx<unknown, unknown>,
  hook: MountHook,
  opened: OpenedResources,
  services: BenchServices,
  warmup: number,
  reps: number,
  notes: string[],
  progress?: (u: ProgressUpdate) => void,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<MountOutcome> {
  let leaf: unknown;
  const paints: number[] = [];
  for (let i = 0; i < warmup + reps; i += 1) {
    if (leaf !== undefined) {
      try {
        await withTimeout(
          Promise.resolve(spec.unmount(leaf)),
          timeoutMs,
          `unmount rep ${i} (mount phase "${phase.id}")`,
        );
      } catch (err) {
        notes.push(`unmount (mount phase rep ${i}): ${message(err)}`);
      }
      leaf = undefined;
    }
    await settle();
    // Snapshot per-rep opened resources: every rep must be a genuine cold
    // open, so each rep's fixture is deleted before the next mount
    // (create_note rejects an existing name, and the spec docstring's
    // "fresh file" promise depends on it).
    const pathsBefore = opened.paths.length;
    const tabsBefore = opened.tabIds.length;
    progress?.({
      event: "rep",
      tier: tier.id,
      phase: phase.id,
      rep: i + 1,
      reps: warmup + reps,
    });
    const t0 = performance.now();
    leaf = await withTimeout(
      spec.mount(hook, ctx.fixture),
      timeoutMs,
      `mount rep ${i} (mount phase: ${phase.id})`,
    );
    await frame();
    const paint = performance.now() - t0;
    if (i >= warmup) paints.push(paint);
    // Restore cold state BEFORE deleting the fixture or closing the tab so
    // views release heavy child trees (card editors, scenes) while mounted;
    // keep the LAST rep's leaf open for interaction phases and tier finally.
    if (i < warmup + reps - 1) {
      if (leaf !== undefined) {
        try {
          await withTimeout(
            Promise.resolve(spec.unmount(leaf)),
            timeoutMs,
            `unmount rep ${i} (mount phase "${phase.id}")`,
          );
        } catch (err) {
          notes.push(`unmount (mount phase rep ${i}): ${message(err)}`);
        }
        leaf = undefined;
      }
      const openedPaths = opened.paths.splice(pathsBefore);
      const openedTabs = opened.tabIds.splice(tabsBefore);
      for (const path of openedPaths) {
        try {
          await services.deleteFixtureTab(path);
        } catch (err) {
          notes.push(
            `deleteFixtureTab "${path}" (mount rep ${i}): ${message(err)}`,
          );
        }
      }
      for (const tabId of openedTabs) {
        try {
          await services.closeTab(tabId);
        } catch (err) {
          notes.push(`closeTab "${tabId}" (mount rep ${i}): ${message(err)}`);
        }
      }
    }
  }
  ctx.leaf = leaf;
  ctx.i = 0;
  const stats = collectStats([], paints);
  const row: StatRow = {
    tier: tier.id,
    phase: phase.id,
    n: reps,
    meanMs: stats.meanMs,
    p50Ms: stats.p50Ms,
    p95Ms: stats.p95Ms,
    maxMs: stats.maxMs,
    madMs: stats.madMs,
    kind: "mount",
    note: phase.note,
    ...(phase.budgetMs !== undefined ? { budgetMs: phase.budgetMs } : {}),
  };
  progress?.({ event: "phase-end", tier: tier.id, phase: phase.id, reps, row });
  return { leaf, row };
}

async function runInteractionPhase(
  phase: {
    id: string;
    reset?(ctx: PhaseCtx<unknown, unknown>): void | Promise<void>;
    settleMs?: number;
    run(ctx: PhaseCtx<unknown, unknown>): void | Promise<void>;
    note?: string;
    reps?: number;
    kind?: "interaction" | "point";
    budgetMs?: number;
  },
  tier: { id: string },
  ctx: PhaseCtx<unknown, unknown>,
  warmup: number,
  reps: number,
  progress?: (u: ProgressUpdate) => void,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<StatRow> {
  const commits: number[] = [];
  const paints: number[] = [];
  // Timing mode is decided by whether `run` returns a promise — but the
  // dispatch itself MUST fall inside the timed window (a sync run must be
  // flushSync-wrapped to measure commit; an async run must start when the
  // timer does, not before it). Classify on the first rep — it's warmup,
  // so the call is free — and reuse the mode for the measured reps.
  let asyncMode: boolean | undefined;
  for (let i = 0; i < warmup + reps; i += 1) {
    ctx.i = i;
    if (phase.settleMs) await sleep(phase.settleMs);
    if (phase.reset) {
      await settle();
      await withTimeout(
        Promise.resolve(phase.reset(ctx)),
        timeoutMs,
        `reset "${phase.id}" rep ${i}`,
      );
      await settle();
    }
    progress?.({
      event: "rep",
      tier: tier.id,
      phase: phase.id,
      rep: i + 1,
      reps: warmup + reps,
    });
    const measured = i >= warmup;
    if (asyncMode === undefined) {
      const t0 = performance.now();
      const r = phase.run(ctx);
      asyncMode = r instanceof Promise;
      const done = Promise.resolve(r);
      await withTimeout(
        done,
        timeoutMs,
        `"${phase.id}" classification rep ${i}`,
      );
      await frame();
      if (measured) paints.push(performance.now() - t0);
    } else if (asyncMode) {
      if (measured) {
        const openedWindow =
          benchTrace.isEnabled() && !benchTrace.hasActiveWindow();
        if (openedWindow) {
          benchTrace.beginWindow({ tier: tier.id, phase: phase.id, rep: i });
        }
        try {
          const t = await withTimeout(
            stepAsync(() => Promise.resolve(phase.run(ctx))),
            timeoutMs,
            `"${phase.id}" rep ${i}`,
          );
          paints.push(t.paint);
        } finally {
          if (openedWindow && benchTrace.hasActiveWindow()) {
            await benchTrace.endWindow();
          }
        }
      } else {
        await withTimeout(
          Promise.resolve(phase.run(ctx)),
          timeoutMs,
          `"${phase.id}" warmup rep ${i}`,
        );
      }
    } else {
      const openedWindow =
        measured && benchTrace.isEnabled() && !benchTrace.hasActiveWindow();
      if (openedWindow) {
        benchTrace.beginWindow({ tier: tier.id, phase: phase.id, rep: i });
      }
      try {
        const t = await step(() => void phase.run(ctx));
        if (measured) {
          commits.push(t.commit);
          paints.push(t.paint);
        }
      } finally {
        if (openedWindow && benchTrace.hasActiveWindow()) {
          await benchTrace.endWindow();
        }
      }
    }
  }
  const stats = collectStats(commits, paints);
  const row: StatRow = {
    tier: tier.id,
    phase: phase.id,
    n: reps,
    // Async phases have no render/commit decomposition (the work is off the
    // main thread), so the field stays absent rather than being reported as a
    // measured 0.00ms. The formatter emits an empty cell for it.
    ...(commits.length > 0 ? { commitP50Ms: stats.commitP50Ms } : {}),
    meanMs: stats.meanMs,
    p50Ms: stats.p50Ms,
    p95Ms: stats.p95Ms,
    maxMs: stats.maxMs,
    madMs: stats.madMs,
    note: phase.note,
    kind: phase.kind ?? "interaction",
    ...(phase.budgetMs !== undefined ? { budgetMs: phase.budgetMs } : {}),
  };
  progress?.({ event: "phase-end", tier: tier.id, phase: phase.id, reps, row });
  return row;
}

/** Async-interaction timing: dispatch → await effect promise → painted
 *  frame. Paint-only (no commit decomposition; the work is off-thread).
 *  CONTRACT: `fn`'s promise resolves AFTER the frame showing the
 *  interaction's effect (graph: scene painted, not worker ack). */
export async function stepAsync(
  fn: () => Promise<void>,
): Promise<{ commit: number; paint: number }> {
  const t0 = performance.now();
  await fn();
  await frame();
  return { commit: 0, paint: performance.now() - t0 };
}

function errorRow(
  tier: string,
  phase: string,
  msg: string,
  budgetMs?: number,
): StatRow {
  return {
    tier,
    phase,
    n: 0,
    meanMs: 0,
    p50Ms: 0,
    p95Ms: 0,
    maxMs: 0,
    note: `ERROR: ${msg}`,
    // Failed rows are interaction-shaped so the summary CANNOT skip them: it
    // filters `kind === "interaction"` when picking the worst row, and a
    // failure without that tag used to vanish from the verdict entirely.
    kind: "interaction",
    failed: true,
    ...(budgetMs !== undefined ? { budgetMs } : {}),
  };
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
