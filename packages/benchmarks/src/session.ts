/**
 * BenchmarkSession — the suite-level contract around the kernel. Entries are
 * executed sequentially under one host session; trace teardown and host
 * quiescence are owned by the runner, in finally paths, so a failed entry
 * cannot strand the next one. The same `runSurface` used by a single
 * `dev:bench:<id>` command drives every entry of `dev:bench:all`.
 */
import {
  buildSummarySnapshot,
  formatBenchmarkSummary,
  formatSummarySnapshot,
  type BenchmarkSection,
  type BenchmarkSummarySnapshot,
} from "./format";
import { runSurface } from "./kernel";
import {
  aggregateLoaf,
  type LoafSummary,
  type LoafWindowLike,
} from "./loaf";
import {
  quiesceSafely,
  type BenchTraceHandle,
} from "./lifecycle";
import { benchTrace } from "./openTrace";
import type {
  BenchServices,
  BenchmarkEntry,
  RunOptions,
  SurfaceRun,
} from "./spec";

export interface BenchmarkSessionOptions extends RunOptions {
  /** Previous `benchmarks-latest.json` payload for bottleneck deltas. */
  previous?: BenchmarkSummarySnapshot;
  /** Services when the session is constructed with options only. */
  services?: BenchServices;
}

export interface BenchmarkSuiteRun {
  runs: SurfaceRun[];
  sections: BenchmarkSection[];
  failed: boolean;
  notes: string[];
  loafSummary: LoafSummary;
  snapshot: BenchmarkSummarySnapshot;
  /** Markdown for `benchmarks-summary.md`. */
  summary: string;
  /** JSON for `benchmarks-latest.json`. */
  snapshotJson: string;
}

function isServices(
  value: BenchServices | BenchmarkSessionOptions,
): value is BenchServices {
  return "openFixtureTab" in value;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** One suite run. Construct with `(services, options)` or `(options)` where
 *  `options.services` carries the host seam. */
export class BenchmarkSession {
  private readonly services: BenchServices | null;
  private readonly options: BenchmarkSessionOptions;

  constructor(
    servicesOrOptions: BenchServices | BenchmarkSessionOptions = {},
    options: BenchmarkSessionOptions = {},
  ) {
    if (isServices(servicesOrOptions)) {
      this.services = servicesOrOptions;
      this.options = options;
    } else {
      this.services = servicesOrOptions.services ?? null;
      this.options = { ...servicesOrOptions, ...options };
    }
  }

  private requireServices(): BenchServices {
    if (!this.services) {
      throw new Error("[benchmarks] BenchmarkSession needs BenchServices");
    }
    return this.services;
  }

  /** Run one declarative or direct entry through the unified lifecycle. */
  async runEntry(
    entry: BenchmarkEntry,
    services: BenchServices = this.requireServices(),
  ): Promise<SurfaceRun> {
    return runSurface(entry, services, this.options);
  }

  /** Run every entry in order and fold them into one report + snapshot. */
  async run(
    entries: readonly BenchmarkEntry[],
    services: BenchServices = this.requireServices(),
  ): Promise<BenchmarkSuiteRun> {
    const environment = this.options.environment;
    const trace: BenchTraceHandle | undefined =
      this.options.trace ??
      (this.options.manageTrace === false ? undefined : benchTrace);
    const notes: string[] = [];
    const runs: SurfaceRun[] = [];
    const entryWindows: LoafWindowLike[] = [];

    try {
      await environment?.onSessionStart?.();
      for (const entry of entries) {
        const run = await this.runEntry(entry, services);
        runs.push(run);
        notes.push(...run.notes.map((note) => `${entry.id}: ${note}`));
        entryWindows.push(...(trace?.getWindows?.() ?? []));
      }
    } catch (err) {
      notes.push(`session: ${message(err)}`);
    } finally {
      try {
        await quiesceSafely(environment, "session", notes);
      } finally {
        try {
          await environment?.onSessionEnd?.();
        } catch (err) {
          notes.push(`onSessionEnd: ${message(err)}`);
        }
        if (trace && this.options.manageTrace !== false) {
          try {
            await trace.setEnabled(false);
          } catch (err) {
            notes.push(`trace teardown (session): ${message(err)}`);
          }
        }
      }
    }

    const sections: BenchmarkSection[] = runs.map((run) => ({
      id: run.id,
      name: run.name,
      rows: run.rows,
      ...(run.notes.length > 0 ? { notes: run.notes } : {}),
    }));
    const windows: readonly LoafWindowLike[] =
      entryWindows.length > 0 ? entryWindows : (trace?.getWindows?.() ?? []);
    const snapshot = buildSummarySnapshot(
      sections,
      this.options.previous ? { previous: this.options.previous } : {},
    );

    return {
      runs,
      sections,
      failed: runs.some((run) => run.failed) || runs.length !== entries.length,
      notes,
      loafSummary: aggregateLoaf(windows.flatMap((w) => [...w.browser.loafFrames])),
      snapshot,
      summary: formatBenchmarkSummary(sections, { snapshot }),
      snapshotJson: formatSummarySnapshot(snapshot),
    };
  }
}

/** Convenience wrapper for a one-shot suite run. */
export function runBenchmarkSuite(
  entries: readonly BenchmarkEntry[],
  services: BenchServices,
  options: BenchmarkSessionOptions = {},
): Promise<BenchmarkSuiteRun> {
  return new BenchmarkSession(services, options).run(entries, services);
}
