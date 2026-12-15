/** Coded outcome shape the direct transport returns (ADR-0140 decision 9). */
export interface GraphSnapshotOutcomeError {
  readonly code: string;
  readonly endpoint: string;
  readonly message: string;
}

export type GraphSnapshotOutcome =
  | { readonly ok: true; readonly value: Uint8Array }
  | { readonly ok: false; readonly error: GraphSnapshotOutcomeError };

/** Terminal failure of one snapshot load, after the retry budget is spent. */
export type GraphSnapshotFailure =
  | { kind: "outcome"; code: string; message: string }
  | { kind: "thrown"; error: unknown };

export interface GraphSnapshotLoaderDeps {
  fetchSnapshot: (signal: AbortSignal) => Promise<GraphSnapshotOutcome>;
  commit: (snapshot: Uint8Array) => void;
  fail: (failure: GraphSnapshotFailure) => void;
  maxAttempts?: number;
}

export interface GraphSnapshotLoader {
  load: () => Promise<void>;
  cancel: () => void;
  dispose: () => void;
}

const DEFAULT_MAX_ATTEMPTS = 3;

const RETRYABLE_CODES: ReadonlySet<string> = new Set([
  "stale_generation",
  "core_restarted",
]);

function isRetryableThrown(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; name?: unknown };
  if (
    typeof candidate.code === "string" &&
    RETRYABLE_CODES.has(candidate.code)
  ) {
    return true;
  }
  return (
    candidate.name === "CoreRestartedError" ||
    candidate.name === "StaleGenerationError"
  );
}

/**
 * One in-flight snapshot fetch at a time. `load` aborts the previous call's
 * controller and advances the sequence; callbacks from a superseded or
 * cancelled call are dropped. Outcomes coded `stale_generation` /
 * `core_restarted` (and thrown errors carrying those codes) retry inside
 * the same load, up to `maxAttempts` fetches.
 */
export function createGraphSnapshotLoader(
  deps: GraphSnapshotLoaderDeps,
): GraphSnapshotLoader {
  const maxAttempts = Math.max(
    1,
    Math.floor(deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS),
  );
  let sequence = 0;
  let controller: AbortController | null = null;
  let disposed = false;

  const cancel = (): void => {
    sequence += 1;
    controller?.abort();
    controller = null;
  };

  const load = async (): Promise<void> => {
    if (disposed) return;
    controller?.abort();
    const own = new AbortController();
    controller = own;
    sequence += 1;
    const ownSequence = sequence;
    const isCurrent = (): boolean =>
      !disposed && ownSequence === sequence && !own.signal.aborted;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (!isCurrent()) return;
      let outcome: GraphSnapshotOutcome;
      try {
        outcome = await deps.fetchSnapshot(own.signal);
      } catch (error) {
        if (!isCurrent()) return;
        if (isRetryableThrown(error) && attempt + 1 < maxAttempts) continue;
        deps.fail({ kind: "thrown", error });
        return;
      }
      if (!isCurrent()) return;
      if (outcome.ok) {
        try {
          deps.commit(outcome.value);
        } catch (error) {
          if (isCurrent()) deps.fail({ kind: "thrown", error });
        }
        return;
      }
      if (
        RETRYABLE_CODES.has(outcome.error.code) &&
        attempt + 1 < maxAttempts
      ) {
        continue;
      }
      deps.fail({
        kind: "outcome",
        code: outcome.error.code,
        message: outcome.error.message,
      });
      return;
    }
  };

  return {
    load,
    cancel,
    dispose: () => {
      disposed = true;
      cancel();
    },
  };
}
