import { invoke } from "@tauri-apps/api/core";

import { readClockAnchor, type ClockAnchor } from "./clock";
import {
  bootLongTasks,
  marks,
  RUST_PREFIX,
  rustKeyName,
  rustUs,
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

export interface TimelineEntry {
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
  // Late marks (page_load_finished, focus) can land after `boot` returns —
  // refresh spawn-relative UI marks at report-write time.
  try {
    const fresh = await invoke<Record<string, number>>("get_tti_marks");
    if (meta.timings) Object.assign(meta.timings, fresh);
  } catch {
    // older backend without the command — keep boot-time stamps
  }
  // CEF frame-event marks (real navigation start — earlier than OnLoadStart).
  try {
    const navMarks = await invoke<Record<string, number>>("get_nav_marks");
    if (meta.timings) Object.assign(meta.timings, navMarks);
  } catch {
    // older backend without the command — keep boot-time stamps
  }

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
  /** Duration between two values already in the same domain. */
  const span = (
    phase: string,
    from: number | undefined,
    to: number | undefined,
    interval?: [number, number],
  ) => {
    if (from !== undefined && to !== undefined && to >= from) {
      push(phase, to - from, interval);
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
  seg(
    "ws: frame1 style+layout (forced flush)",
    "frame1_start",
    "frame1_layout",
  );
  seg(
    "ws: frame1 layout → painted (paint+composite)",
    "frame1_layout",
    "workspace_painted",
  );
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

  const clock = await readClockAnchor();
  const anchor = clock.anchor;
  const rust = (name: string): number | undefined => {
    const us = rustUs(meta.timings, name);
    return us === undefined ? undefined : usToMs(us);
  };
  const runtimeConfigured = rust("runtime_configured");
  const builderReady = rust("builder_ready");
  const setupEnter = rust("setup_enter");
  const setupExit = rust("setup_exit");
  const windowReady = rust("window_ready");
  const navStarted = rust("nav_started");
  const pageNavBegan = rust("page_nav_began");
  const pageLoadStarted = rust("page_load_started");
  const pageLoadFinished = rust("page_load_finished");
  const windowMapped = rust("window_mapped");
  const windowShown = rust("window_shown");

  // The old "spawn → setup_enter" bucket is now three rows: runtime config,
  // plugin/handler registration, and CEF initialize (`Builder::run`).
  span(
    "rust: run() → runtime configured (args, settings)",
    0,
    runtimeConfigured,
  );
  span(
    "rust: runtime configured → builder ready (plugins, handlers)",
    runtimeConfigured,
    builderReady,
  );
  span(
    "rust: builder ready → setup_enter (CEF initialize)",
    builderReady,
    setupEnter,
  );
  span("rust: setup_enter → setup_exit (setup body)", setupEnter, setupExit);
  span("rust: setup_exit → window_ready", setupExit, windowReady);
  span(
    "rust: window_ready → nav_started (CEF app navigation admitted)",
    windowReady,
    navStarted,
  );
  span(
    "rust: nav_started → page_load_started (admission → OnLoadStart)",
    navStarted,
    pageLoadStarted,
  );
  span(
    "rust: page_load_started → page_nav_began (OnLoadStart vs loading state)",
    pageLoadStarted,
    pageNavBegan,
  );
  span(
    "rust: page_load_started → page_load_finished (document load)",
    pageLoadStarted,
    pageLoadFinished,
  );
  span("rust: window_mapped → window_shown (focus)", windowMapped, windowShown);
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
    span(
      "rust: window_mapped → first paint (anchored)",
      windowMapped,
      paintedSpawn,
    );
    span(
      "rust: page_load_finished → first paint (anchored)",
      pageLoadFinished,
      paintedSpawn,
    );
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
