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
 *       → closeTab(each opened tab) — guarded, errors accumulate to notes,
 *       never mask the measurement
 * Every resource a mount opens is tracked by the wrapped MountHook, so a
 * throwing phase cannot strand a fixture tab or a vault file.
 */
import { collectStats, frame, settle, step, type StatRow } from "./harness";
import { CONTAMINATED_PREFIX } from "./format";
import {
  isMountPhase,
  type BenchServices,
  type BenchmarkEntry,
  type MountHook,
  type PhaseCtx,
  type ProgressUpdate,
  type RunOptions,
  type SurfaceRun,
  type SurfaceSpec,
} from "./spec";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
// Fast defaults: 26 iterations/phase (6 warmup + 20) made dev:bench:all grind
// for minutes on the heavy surfaces (graph cold-open ~3.3s × 26). 10 (2+8)
// keeps p95 indicative while cutting wall time ~2.6×.
const DEFAULT_WARMUP = 2;
const DEFAULT_REPS = 8;
const DEFAULT_TIMEOUT_MS = 120_000;

/** Outer watchdog: any surface await (build/mount/unmount/reset/async step)
 *  that outlives `ms` rejects — the per-phase catch turns it into a TIMEOUT
 *  ERROR row, so a hung surface can never stall dev:bench:all indefinitely
 *  with no report and no summary. Far above any legitimate phase cost. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  if (ms <= 0) return p;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`[benchmarks] ${label} timed out after ${ms}ms`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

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

/** Run one entry through the kernel — the app-layer command's sole handoff. */
export async function runSurface(
  entry: BenchmarkEntry,
  services: BenchServices,
  opts: RunOptions = {},
): Promise<SurfaceRun> {
  const loaded = await entry.load();
  if ("run" in loaded) {
    try {
      const { rows, notes } = await loaded.run();
      return {
        id: entry.id,
        name: entry.name,
        rows,
        notes: notes ?? [],
        failed: false,
      };
    } catch (err) {
      return {
        id: entry.id,
        name: entry.name,
        rows: [],
        notes: [],
        failed: true,
        error: message(err),
      };
    }
  }
  try {
    validateSpec(loaded);
  } catch (err) {
    // A malformed spec must surface as a failed run, not a throw through
    // the app-layer command (which would leave no report behind).
    return {
      id: entry.id,
      name: entry.name,
      rows: [],
      notes: [],
      failed: true,
      error: message(err),
    };
  }
  return runSurfaceSpec(entry, loaded, opts, services);
}

async function runSurfaceSpec(
  entry: BenchmarkEntry,
  spec: SurfaceSpec<unknown, unknown>,
  opts: RunOptions,
  services: BenchServices,
): Promise<SurfaceRun> {
  const emit = opts.onProgress ?? (() => {});
  const warmup = opts.warmup ?? DEFAULT_WARMUP;
  // Precedence: per-phase reps → run option → spec.reps → default.
  const reps = opts.reps ?? spec.reps ?? DEFAULT_REPS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const rows: StatRow[] = [];
  const notes: string[] = [];
  let failed = false;
  let failure: string | undefined;
  let leaf: unknown;

  // Precondition is checked per PHASE, not once per surface: Chromium clamps a
  // window that loses foreground to ~1 fps mid-run, so a healthy start says
  // nothing about the phases after it.
  const cadenceOf = async (): Promise<number | null> => {
    try {
      return await measureFrameCadence(3);
    } catch {
      return null;
    }
  };
  const surfaceCadence = await cadenceOf();
  if (surfaceCadence === null) {
    notes.push("frame cadence probe failed; contamination checks skipped");
  } else if (surfaceCadence > UNHEALTHY_FRAME_MS) {
    notes.push(
      `${CONTAMINATED_PREFIX}${surfaceCadence.toFixed(0)}ms (> ${UNHEALTHY_FRAME_MS}ms) — ` +
        "numbers measure the host, not the app; keep the window focused and on top",
    );
  }

  for (const tier of spec.tiers) {
    emit({ event: "tier-start", tier: tier.id });
    let fixture: unknown;
    try {
      fixture = await withTimeout(
        Promise.resolve(tier.build()),
        timeoutMs,
        `tier "${tier.id}" build`,
      );
    } catch (err) {
      failed = true;
      failure = message(err);
      rows.push(errorRow(tier.id, "build", message(err)));
      break;
    }

    const opened = {
      paths: [] as string[],
      tabIds: [] as string[],
      files: [] as string[],
    };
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
      openStored: async (path, opts) => {
        const tabId = await services.openStored(path, opts);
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
    const ctx: PhaseCtx<unknown, unknown> = { leaf: undefined, fixture, i: 0 };

    try {
      for (const phase of spec.phases) {
        emit({ event: "phase-start", tier: tier.id, phase: phase.id });
        try {
          const phaseReps = phase.reps ?? reps;
          // Cadence right before the phase: the row it produces is only a
          // measurement if frames were flowing while it ran.
          const phaseCadence = await cadenceOf();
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
              warmup,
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
              warmup,
              phaseReps,
              emit,
              timeoutMs,
            );
          }
          if (phaseCadence !== null && phaseCadence > UNHEALTHY_FRAME_MS) {
            row.contaminated = true;
            row.note = `${
              row.note ? `${row.note} — ` : ""
            }CONTAMINATED: frame cadence ${phaseCadence.toFixed(0)}ms`;
          }
          rows.push(row);
        } catch (err) {
          failed = true;
          failure = message(err);
          rows.push(errorRow(tier.id, phase.id, message(err), phase.budgetMs));
          break; // fail-fast: remaining phases AND tiers skipped
        }
      }
    } finally {
      // Tier restoration staircase — guarded; errors accumulate, never mask.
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
    rows,
    notes,
    failed,
    error: failure,
  };
}

interface MountOutcome {
  leaf: unknown;
  row: StatRow;
}

async function runMountPhase(
  spec: SurfaceSpec<unknown, unknown>,
  phase: { id: string; note?: string; reps?: number; budgetMs?: number },
  tier: { id: string },
  ctx: PhaseCtx<unknown, unknown>,
  hook: MountHook,
  opened: { paths: string[]; tabIds: string[]; files: string[] },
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
      spec.mount(hook, ctx.fixture), // resolves when interactive
      timeoutMs,
      `mount rep ${i} (mount phase: ${phase.id})`,
    );
    await frame(); // first visible frame lands inside the measured window
    const paint = performance.now() - t0;
    if (i >= warmup) paints.push(paint);
    // Restore cold state for the next rep (keep the LAST rep's leaf open —
    // interaction phases run against it, and the tier finally cleans it).
    if (i < warmup + reps - 1) {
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
    // Real-world gap between reps (typing cadence, debounce windows, async
    // preview loads) — NOT timed.
    if (phase.settleMs) await sleep(phase.settleMs);
    // Restore the leaf to its post-mount baseline before every rep so each
    // measured sample does the SAME work (mutating the same leaf cumulatively
    // folds heterogeneous samples into one row). NOT timed.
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
      // Classification rep: dispatch and time from before it. The promise
      // (if any) is awaited so its work lands in the sample.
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
        const t = await withTimeout(
          stepAsync(() => Promise.resolve(phase.run(ctx))),
          timeoutMs,
          `"${phase.id}" rep ${i}`,
        );
        paints.push(t.paint);
      } else {
        await withTimeout(
          Promise.resolve(phase.run(ctx)),
          timeoutMs,
          `"${phase.id}" warmup rep ${i}`,
        );
      }
    } else {
      const t = await step(() => void phase.run(ctx));
      if (measured) {
        commits.push(t.commit);
        paints.push(t.paint);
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
    note: phase.note,
    kind: "interaction",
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
  await fn(); // contract: resolves after the effect's visible frame
  await frame(); // guard against late paints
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

/** Median frame interval over a few rAF hops — the run's own precondition.
 *
 *  Chromium throttles a backgrounded/occluded window to ~1 frame per second,
 *  and a contended host stretches frames far past 16.7ms. Either way the numbers
 *  that follow measure the environment, so a surface records the fact instead
 *  of publishing fiction as latency. */
export async function measureFrameCadence(samples = 5): Promise<number> {
  const gaps: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const t0 = performance.now();
    await frame();
    gaps.push(performance.now() - t0);
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/** Above this, the frame cadence itself invalidates a paint measurement. */
const UNHEALTHY_FRAME_MS = 40;

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
