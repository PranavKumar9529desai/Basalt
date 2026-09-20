/**
 * commitCapture — a render-commit window recorder for benchmark attribution.
 *
 * The benchmark kernel times a whole interaction (note open, search open, …)
 * as one paint number. This module splits out the React render/commit portion:
 * `begin()` opens a named window, `commit()` records each render probe event
 * that lands inside it (aggregated per probe `id`), and `end()` returns a flat
 * summary — so a bench spec can append "react 21.4ms ×4 → panes 10.1, …" to
 * its trace row without a DevTools extension or an interactive browser.
 *
 * Deliberately pure: no react, no DOM, no clock. What callers feed in is what
 * gets summed — the app layer's <RenderProbe> drains the exact same shape from
 * `<Profiler onRender>`. Unit-tested headless against synthetic records;
 * every method is a no-op when no window is open.
 */
export interface CommitRecord {
  /** The probe region this record came from (sibling probes, distinct ids). */
  id: string;
  /** React's phase string ("mount" | "update" | "nested-update"). */
  phase: string;
  /** Actual ms spent rendering the probed subtree for this commit. */
  actualDuration: number;
  /** Estimated ms with no memoization — the memoization headroom. */
  baseDuration: number;
  /** When React began rendering this commit. */
  startTime: number;
  /** When React committed it. */
  commitTime: number;
}

export interface CommitSpan {
  /** The probe region id — disjoint sibling probes, so sums compose. */
  id: string;
  /** Commits this region rendered inside the window. */
  commits: number;
  mounts: number;
  updates: number;
  /** Sum of actualDuration across the region's commits. */
  totalMs: number;
  maxMs: number;
  /** Sum of baseDuration — the best the region could do with full memoization. */
  baseMs: number;
}

export interface CommitSummary {
  label: string;
  commits: number;
  /** Sum of actualDuration over every recorded commit in the window. */
  totalMs: number;
  baseMs: number;
  /** Window span: first commit start → last commit commit time (0 if none). */
  spanMs: number;
  spans: CommitSpan[];
}

interface WindowState {
  label: string;
  spans: Map<string, CommitSpan>;
  commits: number;
  totalMs: number;
  baseMs: number;
  // Infinity sentinel: a real first commit can legitimately start at 0, so
  // "has this been set yet?" can't be encoded as `=== 0`.
  firstStart: number;
  lastCommit: number;
}

let open: WindowState | null = null;

export const commitCapture = {
  /** Open a named capture window, discarding any previous un-ended() one. */
  begin(label: string): void {
    open = {
      label,
      spans: new Map(),
      commits: 0,
      totalMs: 0,
      baseMs: 0,
      firstStart: Number.POSITIVE_INFINITY,
      lastCommit: 0,
    };
  },

  /** Record a render-probe commit; dropped unless a window is open. */
  commit(rec: CommitRecord): void {
    if (!open) return;
    const w = open;
    w.commits += 1;
    w.totalMs += rec.actualDuration;
    w.baseMs += rec.baseDuration;
    if (rec.startTime < w.firstStart) w.firstStart = rec.startTime;
    if (rec.commitTime > w.lastCommit) w.lastCommit = rec.commitTime;
    let span = w.spans.get(rec.id);
    if (!span) {
      span = {
        id: rec.id,
        commits: 0,
        mounts: 0,
        updates: 0,
        totalMs: 0,
        maxMs: 0,
        baseMs: 0,
      };
      w.spans.set(rec.id, span);
    }
    span.commits += 1;
    span.mounts += rec.phase === "mount" ? 1 : 0;
    span.updates += rec.phase !== "mount" ? 1 : 0;
    span.totalMs += rec.actualDuration;
    span.baseMs += rec.baseDuration;
    span.maxMs = Math.max(span.maxMs, rec.actualDuration);
  },

  /** Close the window and return its aggregate (null if none was open). */
  end(): CommitSummary | null {
    const w = open;
    open = null;
    if (!w) return null;
    const spans = [...w.spans.values()].sort((a, b) => b.totalMs - a.totalMs);
    return {
      label: w.label,
      commits: w.commits,
      totalMs: w.totalMs,
      baseMs: w.baseMs,
      spanMs: w.commits ? w.lastCommit - w.firstStart : 0,
      spans,
    };
  },
};

/** One-line attribution for a bench trace row, e.g.
 *  "react 21.4ms ×4 → panes 10.1, dock-left 6.3, chrome 1.8". */
export function formatCommitSummary(s: CommitSummary): string {
  const head = `react ${s.totalMs.toFixed(1)}ms ×${s.commits}`;
  if (s.spans.length === 0) return `${head} (no probed commits)`;
  const parts = s.spans.map((sp) => `${sp.id} ${sp.totalMs.toFixed(1)}`);
  return `${head} → ${parts.join(", ")}`;
}