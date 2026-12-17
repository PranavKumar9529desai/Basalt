import { readClockAnchor, type ClockAnchor } from "./clock";
import {
  bootLongTasks,
  marks,
  RUST_PREFIX,
  rustKeyName,
  usToMs,
} from "./marks";

/**
 * Row derivation for the TTI report: every duration the report prints is
 * computed here, from marks on two domains, and nothing is formatted.
 *
 * Two rules keep the numbers honest:
 * - Webview rows are differences of `performance.now()` marks; a row that
 *   mixes a webview mark with a Rust mark is either converted by the clock
 *   anchor or not printed at all.
 * - Only single-segment rows are ranked. A row whose interval contains
 *   another row's interval is a composite that re-labels work already counted.
 */

export interface TtiBootMeta {
  status: string;
  note_count: number;
  /** Rust phase durations in µs, straight from BootResult.timings. */
  timings?: Record<string, number>;
}

export interface TtiRow {
  phase: string;
  ms: number;
  /** Webview-clock interval for a single-segment row; absent on aggregates. */
  interval?: [number, number];
}

interface TimelineEntry {
  mark: string;
  spawn: number;
  source: "js" | "rust";
}

export interface TtiDerivation {
  rows: TtiRow[];
  /** Ranked leaf rows — the critical-path table. */
  bottlenecks: TtiRow[];
  timeline: TimelineEntry[];
  anchor?: ClockAnchor;
  residualMs?: number;
  jitterMs?: number;
  /** Cross-domain rows are trustworthy only when true. */
  anchored: boolean;
  painted?: number;
  longTaskTotalMs: number;
  longTasksInWindow: number;
  longTaskWindowMs: number;
}

export async function deriveTti(meta: TtiBootMeta): Promise<TtiDerivation> {
  const m = (n: string) => marks[n];
  const has = (...ns: string[]) => ns.every((n) => marks[n] !== undefined);
  const inlineStart = m("inline_script");
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;

  const rows: TtiRow[] = [];
  const push = (
    phase: string,
    ms: number | undefined,
    interval?: [number, number],
  ) => {
    if (ms !== undefined && Number.isFinite(ms) && ms >= 0) {
      rows.push({ phase, ms, interval });
    }
  };
  /** Webview segment; carries its interval so ranking can drop composites. */
  const seg = (phase: string, fromMark: string, toMark: string) => {
    const from = m(fromMark);
    const to = m(toMark);
    if (from !== undefined && to !== undefined && to >= from) {
      push(phase, to - from, [from, to]);
    }
  };

  // Nav-relative: `performance.now()` zero IS navigation start, so the bare
  // mark is the nav→x duration. `inline_script` is a separate, later origin.
  if (has("js_entry"))
    push("webview: nav → js_entry (fetch + eval)", m("js_entry"), [
      0,
      m("js_entry"),
    ]);
  if (has("js_entry") && inlineStart !== undefined)
    seg(
      "webview: inline script → js_entry (module graph eval)",
      "inline_script",
      "js_entry",
    );
  if (nav?.responseEnd) {
    push("nav: start → responseEnd (network to HTML)", nav.responseEnd, [
      0,
      nav.responseEnd,
    ]);
    push(
      "nav: responseEnd → js_entry (scripts fetch+eval)",
      m("js_entry") - nav.responseEnd,
      [nav.responseEnd, m("js_entry")],
    );
    push(
      "nav: DCL → loadEvent",
      nav.loadEventEnd - nav.domContentLoadedEventEnd,
    );
  }
  seg("webview: js entry → loader start", "js_entry", "loader_start");
  seg("loader: splash → 'Loading vault…' spinner", "js_entry", "pending_shown");
  seg("loader: 'Loading vault…' visible", "pending_shown", "boot_resolved");
  seg("loader: invoke(boot) round-trip", "loader_start", "boot_resolved");
  seg(
    "react: boot resolved → Shell committed",
    "boot_resolved",
    "shell_committed",
  );
  seg("react: boot resolved → mount effect", "boot_resolved", "mount_effect");
  seg(
    "window: Shell committed → first painted frame",
    "shell_committed",
    "workspace_painted",
  );
  // Split that window into vsync vs occupancy, then style+layout, then
  // paint+composite (marks produced by Boot.tsx's rAF chain + forceLayoutFlush
  // + the setTimeout(0) occupancy probe).
  seg(
    "ws: Shell committed → next task (main-thread busy?)",
    "shell_committed",
    "frame1_task0",
  );
  seg(
    "ws: Shell committed → frame1 start (vsync wait + sched)",
    "shell_committed",
    "frame1_start",
  );
  // Work vs presentation: the forced layout flush is stamped at commit time,
  // so it is priced without a compositor frame; the rAF wait that follows is
  // pure frame delivery (a parked or occluded window has no frame to give).
  seg(
    "ws: mount effect → layout done (forced flush)",
    "mount_effect",
    "layout_done",
  );
  seg(
    "ws: layout done → frame1 start (vsync wait + sched)",
    "layout_done",
    "frame1_start",
  );
  // Window state at commit, as 1/0 flags: a starved rAF is a parked or
  // occluded window, and these say which.
  if (m("doc_hidden") !== undefined) push("ws: document hidden at layout (1=yes)", 1);
  if (m("doc_unfocused") !== undefined) push("ws: document unfocused at layout (1=yes)", 1);
  // rAF cadence right after boot — a gap > ~17 ms is a dropped-vsync frame.
  for (let i = 2; i <= 5; i++) {
    const from = m(`raf_frame${i - 1}`);
    const to = m(`raf_frame${i}`);
    if (from !== undefined && to !== undefined && to > from)
      push(`ws: rAF frame${i - 1}→${i} inter-arrival`, to - from);
  }
  seg(
    "window: shown → first painted frame",
    "show_resolved",
    "workspace_painted",
  );
  seg(
    "react: Shell committed → editor chunk loaded",
    "shell_committed",
    "editor_chunk_loaded",
  );
  seg(
    "react: Shell committed → editor committed",
    "shell_committed",
    "editor_committed",
  );
  seg(
    "window: Shell committed → fonts ready",
    "shell_committed",
    "fonts_ready",
  );
  seg(
    "react: workspace painted → editor committed",
    "workspace_painted",
    "editor_committed",
  );
  if (inlineStart !== undefined && has("workspace_painted"))
    push(
      "window: inline script → painted",
      m("workspace_painted") - inlineStart,
    );
  if (m("workspace_painted") !== undefined)
    push("TTI (webview): nav start → painted", m("workspace_painted"), [
      0,
      m("workspace_painted"),
    ]);
  // Compositor-independent headline: everything the app controls is done at
  // `layout_done`; the gap to `workspace_painted` is frame delivery.
  if (m("layout_done") !== undefined)
    push("TTI (work): nav start → layout done", m("layout_done"), [
      0,
      m("layout_done"),
    ]);

  const clock = await readClockAnchor();
  const anchor = clock.anchor;
  if (anchor?.exec_to_main_ms != null) {
    push("rust: exec → run() (procfs, ±10 ms)", anchor.exec_to_main_ms);
  }

  const painted = m("workspace_painted");
  const paintedSpawn =
    anchor && painted !== undefined
      ? performance.timeOrigin + painted - anchor.process_epoch_ms
      : undefined;
  if (clock.valid && paintedSpawn !== undefined) {
    // Headline: what the user waits from launch. The webview-only number
    // excludes exec→run and all of Rust setup.
    push("TTI (process, anchored): spawn → painted", paintedSpawn);
  }

  // Main-thread truth: how much of the JS window was blocked by long tasks.
  // >80% ⇒ only removing work helps; <50% ⇒ waiting on I/O or vsync.
  const jsEntry = m("js_entry");
  const longTasksInWindow = bootLongTasks.filter(
    (t) =>
      jsEntry !== undefined &&
      painted !== undefined &&
      t.startTime + t.duration > jsEntry &&
      t.startTime < painted,
  );
  const longTaskWindowMs = longTasksInWindow.reduce(
    (s, t) => s + t.duration,
    0,
  );
  if (jsEntry !== undefined && painted !== undefined && painted > jsEntry) {
    push(
      "main-thread: long-task time inside js_entry → painted",
      longTaskWindowMs,
    );
    push(
      "main-thread: long-task share of js_entry → painted (%)",
      (longTaskWindowMs / (painted - jsEntry)) * 100,
    );
  }

  // Unified spawn timeline — JS marks converted with the clock anchor, so
  // overlap between Rust setup and webview startup is visible instead of
  // inferred from two clocks that disagree by ~127 ms.
  const timeline: TimelineEntry[] = [];
  for (const [key, us] of Object.entries(meta.timings ?? {})) {
    if (key.startsWith(RUST_PREFIX))
      timeline.push({
        mark: rustKeyName(key),
        spawn: usToMs(us),
        source: "rust",
      });
  }
  if (anchor) {
    for (const [name, at] of Object.entries(marks)) {
      timeline.push({
        mark: name,
        spawn: performance.timeOrigin + at - anchor.process_epoch_ms,
        source: "js",
      });
    }
  }
  timeline.sort((a, b) => a.spawn - b.spawn);

  const segments = rows.filter(
    (r) =>
      r.interval !== undefined &&
      !r.phase.startsWith("TTI") &&
      !r.phase.includes("inter-arrival") &&
      // Same work as the row above it, split at a different mark — ranking it
      // would double-count the entry window.
      !r.phase.includes("inline script → js_entry"),
  );
  const leaves = segments.filter(
    (r) =>
      !segments.some(
        (o) =>
          o !== r &&
          o.interval![0] >= r.interval![0] - 1 &&
          o.interval![1] <= r.interval![1] + 1 &&
          o.interval![1] - o.interval![0] < r.interval![1] - r.interval![0],
      ),
  );

  return {
    rows,
    bottlenecks: [...leaves].sort((a, b) => b.ms - a.ms).slice(0, 3),
    timeline,
    anchor,
    residualMs: clock.residualMs,
    jitterMs: clock.jitterMs,
    anchored: clock.valid,
    painted,
    longTaskTotalMs: bootLongTasks.reduce((s, t) => s + t.duration, 0),
    longTasksInWindow: longTasksInWindow.length,
    longTaskWindowMs,
  };
}
