import { expectSuccess } from "@workspace/platform";
import { getSharedEndpoints } from "../../session/bootTransport";

/**
 * Clock bridge between the webview and the Rust process clock.
 *
 * `performance.now()` is relative to navigation start; Rust marks are µs since
 * `PROCESS_START`. Subtracting one from the other silently mixed two clocks and
 * produced a 2.77M ms "TTI (process est.)" and a phantom 127 ms gap. The
 * conversion is `timeOrigin + mark - process_epoch_ms`, and the residual of
 * two reads says how far to trust it.
 */

/** `get_clock_anchor` response: wall clock at spawn + spawn-relative uptime. */
export interface ClockAnchor {
  process_epoch_ms: number;
  uptime_ms: number;
  exec_to_main_ms: number | null;
}

/** Beyond this, cross-domain arithmetic is reported as unavailable rather
 *  than printed with a straight face. Covers clock skew plus IPC jitter. */
const MAX_CLOCK_RESIDUAL_MS = 5;

export interface ClockReading {
  anchor?: ClockAnchor;
  /** Webview wall clock − Rust wall clock at the same instant. */
  residualMs?: number;
  /** Spread between the two reads (IPC latency floor). */
  jitterMs?: number;
  /** Residual AND jitter inside `MAX_CLOCK_RESIDUAL_MS`. */
  valid: boolean;
}

export async function readClockAnchor(): Promise<ClockReading> {
  let anchor: ClockAnchor | undefined;
  const residuals: number[] = [];
  for (let i = 0; i < 2; i++) {
    try {
      const a = await getSharedEndpoints().queries.get_clock_anchor().then(expectSuccess);
      if (!a.process_epoch_ms) break;
      anchor = {
        ...a,
        process_epoch_ms: Number(a.process_epoch_ms),
        uptime_ms: Number(a.uptime_ms),
        exec_to_main_ms:
          a.exec_to_main_ms === null ? null : Number(a.exec_to_main_ms),
      };
      residuals.push(
        performance.timeOrigin +
          performance.now() -
          (anchor.process_epoch_ms + anchor.uptime_ms),
      );
    } catch {
      break; // older backend without the command
    }
  }
  const residualMs = residuals[0];
  const jitterMs =
    residuals.length > 1 ? Math.abs(residuals[1] - residuals[0]) : undefined;
  const drift = Math.max(
    Math.abs(residualMs ?? Number.POSITIVE_INFINITY),
    jitterMs ?? 0,
  );
  return {
    anchor,
    residualMs,
    jitterMs,
    valid: drift <= MAX_CLOCK_RESIDUAL_MS,
  };
}
