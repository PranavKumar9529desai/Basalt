/**
 * Main-thread watchdog — rAF heartbeat that detects long tasks.
 *
 * When the main thread is blocked (e.g. infinite loop, heavy synchronous
 * work), the rAF callback fires late. The delta between expected and actual
 * frame time reveals the block duration.
 *
 * Also tracks wall time (started/stopped timestamps) and per-frame gap
 * statistics so the report shows signal even when no single block exceeds
 * the threshold — useful for detecting sub-threshold jank that still
 * causes perceptible lag (e.g. hold-backspace key-repeat queue buildup).
 *
 * Toggle via the `dev:watchdog` command. Stats are written to a temp file
 * via `write_dev_report` so prod runs need no devtools open.
 */

export interface WatchdogEvent {
  timestamp: number;
  durationMs: number;
  stack: string;
}

export interface WatchdogStats {
  active: boolean;
  thresholdMs: number;
  maxBlockMs: number;
  totalBlockedMs: number;
  blockCount: number;
  events: WatchdogEvent[];
  /** When startWatchdog() was called (performance.now()). null if never started. */
  startedAt: number | null;
  /** When stopWatchdog() was called (performance.now()). null if still running. */
  stoppedAt: number | null;
  /** Wall time the watchdog was active: stoppedAt - startedAt (ms). */
  wallMs: number;
  /** Largest observed frame-to-frame gap (ms), regardless of threshold. */
  maxFrameGapMs: number;
  /** Running average of all observed frame gaps (ms). */
  avgFrameMs: number;
  /** Number of frame samples collected. */
  sampleCount: number;
}

const MAX_EVENTS = 50;

let rafId = 0;
let lastFrameTime = 0;
let thresholdMs = 100;
let startedAtPerf = 0;

const stats: WatchdogStats = {
  active: false,
  thresholdMs: 100,
  maxBlockMs: 0,
  totalBlockedMs: 0,
  blockCount: 0,
  events: [],
  startedAt: null,
  stoppedAt: null,
  wallMs: 0,
  maxFrameGapMs: 0,
  avgFrameMs: 0,
  sampleCount: 0,
};

function tick(now: number): void {
  if (!stats.active) return;

  if (lastFrameTime > 0) {
    const delta = now - lastFrameTime;
    // Track ALL frame gaps, not just those above threshold.
    stats.sampleCount++;
    stats.maxFrameGapMs = Math.max(stats.maxFrameGapMs, delta);
    // Running average: avg = (prev_avg * (n-1) + new) / n
    stats.avgFrameMs =
      (stats.avgFrameMs * (stats.sampleCount - 1) + delta) /
      stats.sampleCount;

    if (delta > thresholdMs) {
      const event: WatchdogEvent = {
        timestamp: now,
        durationMs: delta,
        stack: new Error().stack ?? "",
      };
      stats.events.push(event);
      if (stats.events.length > MAX_EVENTS) stats.events.shift();
      stats.blockCount++;
      stats.totalBlockedMs += delta;
      stats.maxBlockMs = Math.max(stats.maxBlockMs, delta);
      console.warn(`[WATCHDOG] Main thread blocked for ${delta.toFixed(1)}ms`);
      console.trace();
    }
  }

  lastFrameTime = now;
  rafId = requestAnimationFrame(tick);
}

/**
 * Start the watchdog. Fires every rAF frame and warns when the main thread
 * is blocked for longer than `threshold` milliseconds.
 */
export function startWatchdog(threshold = 100): void {
  if (stats.active) return;
  thresholdMs = threshold;
  stats.active = true;
  stats.thresholdMs = threshold;
  stats.maxBlockMs = 0;
  stats.totalBlockedMs = 0;
  stats.blockCount = 0;
  stats.events = [];
  stats.maxFrameGapMs = 0;
  stats.avgFrameMs = 0;
  stats.sampleCount = 0;
  startedAtPerf = performance.now();
  stats.startedAt = startedAtPerf;
  stats.stoppedAt = null;
  stats.wallMs = 0;
  lastFrameTime = 0;
  rafId = requestAnimationFrame(tick);
  console.log(`[WATCHDOG] Started (threshold: ${threshold}ms)`);
}

/** Stop the watchdog and freeze current stats. */
export function stopWatchdog(): void {
  if (!stats.active) return;
  stats.active = false;
  cancelAnimationFrame(rafId);
  stats.stoppedAt = performance.now();
  stats.wallMs = stats.stoppedAt - startedAtPerf;
  console.log(
    `[WATCHDOG] Stopped — ${stats.blockCount} block(s), max ${stats.maxFrameGapMs.toFixed(1)}ms frame gap, ${stats.sampleCount} samples, wall ${stats.wallMs.toFixed(0)}ms`,
  );
}

/** Return current stats (active or frozen). */
export function getWatchdogStats(): Readonly<WatchdogStats> {
  return stats;
}

/**
 * Format stats as a markdown report — written to a temp file via
 * `write_dev_report` so prod runs need no devtools open.
 */
export function formatWatchdogReport(s: Readonly<WatchdogStats>): string {
  const rows = s.events.map(
    (e) =>
      `| ${new Date(e.timestamp).toISOString()} | ${e.durationMs.toFixed(1)} |`,
  );

  const wallNote =
    s.wallMs > 0
      ? `${s.wallMs.toFixed(0)}ms`
      : s.active
        ? "still running"
        : "not started";

  return [
    "# Main-Thread Watchdog Report",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    `- threshold: ${s.thresholdMs}ms`,
    `- active: ${s.active}`,
    `- wall time: ${wallNote}`,
    "",
    "## Summary",
    "",
    `| metric | value |`,
    `|---|---|`,
    `| blocks (>${s.thresholdMs}ms) | ${s.blockCount} |`,
    `| max block | ${s.maxBlockMs.toFixed(1)}ms |`,
    `| total blocked | ${s.totalBlockedMs.toFixed(1)}ms |`,
    `| max frame gap | ${s.maxFrameGapMs.toFixed(1)}ms |`,
    `| avg frame gap | ${s.avgFrameMs.toFixed(1)}ms |`,
    `| frame samples | ${s.sampleCount} |`,
    "",
    "## Events",
    "",
    "| timestamp | duration |",
    "|---|---|",
    ...rows,
    "",
  ].join("\n");
}
