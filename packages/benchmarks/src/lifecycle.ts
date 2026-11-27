/**
 * Suite lifecycle primitives shared by the kernel and the session runner:
 * the optional host environment contract, the frame-cadence stabilization
 * gate, and the per-entry trace/teardown wrapper. All of it is injectable so
 * headless tests can assert lifecycle behavior without a browser or a host.
 */
import { measureFrameCadence, settle } from "./harness";
import type { LoafWindowLike } from "./loaf";

/** A benchmark entry as seen by host lifecycle hooks. */
export interface BenchEntryRef {
  id: string;
  name: string;
}

/** The outcome a host sees when an entry finishes. */
export interface BenchEntryOutcome {
  failed: boolean;
  error?: string;
}

/** An injectable frame-cadence probe; `null` means "cannot judge". */
export type CadenceProbe = (
  samples?: number,
) => number | null | Promise<number | null>;

/** Optional host adapter called around and between measured units. */
export interface BenchEnvironment {
  /** Timer drain, save flush, and memory reclamation between units. */
  quiesce?(scope: "tier" | "entry" | "session"): void | Promise<void>;
  /** Replace the rAF probe (e.g. with a host-provided cadence signal). */
  probeCadence?: CadenceProbe;
  /** Untimed wait used between cadence probes. */
  settleCadence?(): void | Promise<void>;
  onSessionStart?(): void | Promise<void>;
  onSessionEnd?(): void | Promise<void>;
  onEntryStart?(entry: BenchEntryRef): void | Promise<void>;
  onEntryEnd?(entry: BenchEntryRef, outcome: BenchEntryOutcome): void | Promise<void>;
}

/** Median frame interval beyond which a paint row measures the host. */
export const UNHEALTHY_FRAME_MS = 40;

export interface CadenceGateOptions {
  /** Threshold in ms; defaults to UNHEALTHY_FRAME_MS. */
  unhealthyMs?: number;
  /** Probe attempts before declaring a persistent stall; defaults to 3. */
  attempts?: number;
  probe?: CadenceProbe;
  settle?(): void | Promise<void>;
}

export interface CadenceGateResult {
  /** Last readable median interval, or null when every probe failed. */
  cadenceMs: number | null;
  healthy: boolean;
  attempts: number;
  /** True when an early stall cleared during the untimed stabilization gate. */
  stabilized: boolean;
  probeFailed: boolean;
}

/**
 * Probe frame cadence a few times, pausing untimed between probes. A transient
 * stall that clears is a stabilization, not contamination; a stall that
 * survives the gate is a real environment problem and stays flagged.
 */
export async function waitForHealthyCadence(
  samplesOrOptions: number | CadenceGateOptions = 3,
  secondOptions: CadenceGateOptions = {},
): Promise<CadenceGateResult> {
  const samples =
    typeof samplesOrOptions === "number" ? samplesOrOptions : 3;
  const options: CadenceGateOptions =
    typeof samplesOrOptions === "number"
      ? secondOptions
      : { ...samplesOrOptions, ...secondOptions };
  const attempts = Math.max(1, options.attempts ?? 3);
  const threshold = options.unhealthyMs ?? UNHEALTHY_FRAME_MS;
  const probe =
    options.probe ?? ((count?: number) => measureFrameCadence(count ?? samples));
  const pause = options.settle ?? (() => settle());
  let last: number | null = null;

  for (let i = 0; i < attempts; i += 1) {
    let value: number | null;
    try {
      value = await probe(samples);
    } catch {
      value = null;
    }
    if (value === null || !Number.isFinite(value)) {
      return {
        cadenceMs: last,
        healthy: false,
        attempts: i + 1,
        stabilized: false,
        probeFailed: true,
      };
    }
    last = value;
    if (value <= threshold) {
      return {
        cadenceMs: value,
        healthy: true,
        attempts: i + 1,
        stabilized: i > 0,
        probeFailed: false,
      };
    }
    if (i < attempts - 1) await pause();
  }

  return {
    cadenceMs: last,
    healthy: false,
    attempts,
    stabilized: false,
    probeFailed: false,
  };
}

/** The subset of BenchTrace the runner owns. Fakes implement this freely. */
export interface BenchTraceHandle {
  setEnabled(enabled: boolean): void | Promise<void>;
  getWindows?(): readonly LoafWindowLike[];
}

export interface EntryLifecycleOptions {
  environment?: BenchEnvironment;
  trace?: BenchTraceHandle;
  /** Trace enable/reset at start and teardown in finally. Defaults to true. */
  manageTrace?: boolean;
}

export interface LifecycleResult<T> {
  value: T;
  /** Teardown diagnostics; they accompany the run without masking it. */
  notes: string[];
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Run one entry under the shared lifecycle: start hooks and trace reset up
 * front, then quiesce, end hook, and trace teardown in nested finally blocks
 * so a throwing or timing-out entry still leaves a clean host behind.
 */
export async function withEntryLifecycle<T>(
  entry: BenchEntryRef,
  options: EntryLifecycleOptions,
  exec: () => Promise<T>,
): Promise<LifecycleResult<T | undefined>> {
  const environment = options.environment;
  const trace = options.trace;
  const manageTrace = options.manageTrace ?? true;
  const notes: string[] = [];
  let value: T | undefined;

  try {
    await environment?.onEntryStart?.(entry);
    if (manageTrace) await trace?.setEnabled(true);
    value = await exec();
  } finally {
    try {
      await environment?.quiesce?.("entry");
    } catch (err) {
      notes.push(`quiesce (entry "${entry.id}"): ${describe(err)}`);
    }
    try {
      await environment?.onEntryEnd?.(
        entry,
        value === undefined
          ? { failed: true }
          : {
              failed: isFailedRun(value),
              ...(failureOf(value) ? { error: failureOf(value) } : {}),
            },
      );
    } catch (err) {
      notes.push(`onEntryEnd ("${entry.id}"): ${describe(err)}`);
    }
    if (manageTrace) {
      try {
        await trace?.setEnabled(false);
      } catch (err) {
        notes.push(`trace teardown ("${entry.id}"): ${describe(err)}`);
      }
    }
  }

  return { value, notes };
}

function isFailedRun(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>).failed === true
  );
}

function failureOf(value: unknown): string | undefined {
  const error = (value as { error?: unknown } | undefined)?.error;
  return typeof error === "string" && error.length > 0 ? error : undefined;
}

/** Run a host quiesce safely from a tier's finally path. */
export async function quiesceSafely(
  environment: BenchEnvironment | undefined,
  scope: "tier" | "entry" | "session",
  notes: string[],
): Promise<void> {
  if (!environment?.quiesce) return;
  try {
    await environment.quiesce(scope);
  } catch (err) {
    notes.push(`quiesce (${scope}): ${describe(err)}`);
  }
}

/** Wrap an await with the suite watchdog; `<= 0` disables it. */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  if (ms <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`[benchmarks] ${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
