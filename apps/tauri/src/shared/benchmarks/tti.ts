import { invoke } from "@tauri-apps/api/core";
import { basename } from "@workspace/ui";
import type { DirectSpec, StatRow } from "@workspace/benchmarks";

/**
 * TTI instrumentation (ADR-010 counterpart on the boot path).
 *
 * Marks are collected at key startup points (module eval, router loader,
 * first workspace paint) and merged with the Rust-side phase timings that
 * arrive inside `BootResult.timings`. The combined report is written to the
 * temp reports dir via the existing `write_dev_report` command so prod runs
 * need NO devtools open — same pattern as the editor benchmark.
 *
 * Clock notes:
 * - Frontend marks use `performance.now()` (ms since webview navigation start).
 * - Rust timings are µs durations; `process_to_invoke` is anchored at process
 *   spawn (`PROCESS_START` in lib.rs), which the webview cannot see.
 * - "TTI (process est.)" assumes the invoke dispatches immediately after the
 *   loader starts and adds the measured loader→paint tail onto it.
 */

declare global {
  interface Window {
    /** Stamped by an inline script in index.html BEFORE any module fetch. */
    __basaltStart?: number;
  }
}

const marks: Record<string, number> = {};
// `__basaltStart` is stamped by index.html's inline script, which runs AFTER
// the document response and after render-blocking CSS — it is NOT navigation
// start (`performance.now()`'s zero). Recording it under its own name is the
// fix for the old "nav → js_entry" row, which subtracted this mark from
// `js_entry` and printed 99.5 ms for a 423 ms window. Nav-relative rows now
// use the bare marks.
if (typeof window !== "undefined" && window.__basaltStart !== undefined) {
  marks.inline_script = window.__basaltStart;
}
/** One report per session — StrictMode double-mounts must not double-write. */
let reported = false;
let lastMeta: TtiBootMeta | null = null;

interface BootLongTask {
  startTime: number;
  duration: number;
  /** Script src > container name > container type > "self". */
  attribution: string;
}

/** `longtask` entries carry attribution in Chromium; the base lib type omits
 *  it, hence the cast. */
interface LongTaskEntryLike extends PerformanceEntry {
  attribution?: {
    containerType?: string;
    containerName?: string;
    containerSrc?: string;
  }[];
}

const bootLongTasks: BootLongTask[] = [];

if (typeof PerformanceObserver !== "undefined") {
  const record = (list: PerformanceObserverEntryList) => {
    for (const entry of list.getEntries()) {
      const a = (entry as LongTaskEntryLike).attribution?.[0];
      const src = a?.containerSrc?.split("/").pop();
      bootLongTasks.push({
        startTime: entry.startTime,
        duration: entry.duration,
        attribution:
          src || a?.containerName || a?.containerType || entry.name || "unknown",
      });
    }
  };
  try {
    new PerformanceObserver(record).observe({
      entryTypes: ["longtask"],
      buffered: true,
    });
  } catch {
    // buffered or longtask observation not supported in this runtime
    try {
      new PerformanceObserver(record).observe({ entryTypes: ["longtask"] });
    } catch {
      // observation not supported
    }
  }
}

// Aux mark: when every font used by the first paint has finished loading.
// Prompted at module scope so the clock starts at entry eval, not at report
// time; ttiMark stamps the RESOLUTION instant (first-write-wins).
if (typeof document !== "undefined" && document.fonts?.ready) {
  void document.fonts.ready.then(() => ttiMark("fonts_ready"));
}

export function ttiMark(name: string): void {
  if (marks[name] === undefined) marks[name] = performance.now();
}

/** Force a synchronous style+layout of the committed DOM (read side-effect
 * only). rAF callbacks run pre-layout, so timing around this call materialises
 * the first frame's style+layout cost that would otherwise stay lazy until
 * paint — it splits the commit→paint window into layout vs paint. */
export function forceLayoutFlush(): void {
  void document.documentElement.offsetHeight;
}

export interface TtiBootMeta {
  status: string;
  note_count: number;
  /** Rust phase durations in µs, straight from BootResult.timings. */
  timings?: Record<string, number>;
}

/** `get_clock_anchor` response: wall clock at spawn + spawn-relative uptime. */
interface ClockAnchor {
  process_epoch_ms: number;
  uptime_ms: number;
  exec_to_main_ms: number | null;
}

interface TtiRow {
  phase: string;
  ms: number;
  /** Webview-clock interval (ms since nav start) for a single-segment row.
   *  Rows without both ends are aggregates and never ranked. */
  from?: number;
  to?: number;
}

export async function buildTtiReportData(
  meta: TtiBootMeta,
): Promise<{ rows: { phase: string; ms: number }[]; md: string }> {
  // Paint marks are already captured (first-write-wins); stall only until the
  // aux marks (fonts, editor chunk/commit) settle so the snapshot splits the
  // commit→paint window instead of guessing at it.
  if (typeof document !== "undefined" && document.fonts?.ready) {
    const { promise: bail, resolve: bailOut } = Promise.withResolvers<void>();
    const timer = setTimeout(bailOut, 3000);
    await Promise.race([document.fonts.ready.catch(() => undefined), bail]);
    clearTimeout(timer);
  }
  // If a note leaf is mounting (editor chunk already loading), stall until its
  // DOM commits — the commit lands AFTER the shell's first paint, so a paint
  // snapshot alone misses it. No note leaf → skip (clean-session boots).
  if (
    marks["editor_chunk_loaded"] !== undefined &&
    marks["editor_committed"] === undefined
  ) {
    const deadline = performance.now() + 600;
    const { promise, resolve } = Promise.withResolvers<void>();
    const poll = setInterval(() => {
      if (
        marks["editor_committed"] !== undefined ||
        performance.now() > deadline
      ) {
        clearInterval(poll);
        resolve();
      }
    }, 25);
    await promise;
  }
  const m = (n: string) => marks[n];
  const has = (...ns: string[]) => ns.every((n) => marks[n] !== undefined);
  const inlineStart = m("inline_script");
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  // deliveryType is Chromium-only and absent from older lib.dom typings.
  const resources = performance.getEntriesByType("resource") as (PerformanceResourceTiming & {
    deliveryType?: string;
  })[];
  const bootResources = [...resources].sort((a, b) => b.duration - a.duration).slice(0, 10);
  const rows: TtiRow[] = [];
  const push = (
    phase: string,
    ms: number | undefined,
    from?: number,
    to?: number,
  ) => {
    if (ms !== undefined && Number.isFinite(ms) && ms >= 0) {
      rows.push({ phase, ms, from, to });
    }
  };
  /** Single-segment webview row; carries its interval so the bottleneck
   *  table can drop composites that merely re-label other rows. */
  const seg = (phase: string, fromMark: string, toMark: string) => {
    const from = m(fromMark);
    const to = m(toMark);
    if (from !== undefined && to !== undefined && to >= from) {
      push(phase, to - from, from, to);
    }
  };

  // Nav-relative: `performance.now()` zero IS navigation start, so the bare
  // mark is the nav→x duration. `inline_script` is a separate, later origin.
  if (has("js_entry"))
    push("webview: nav → js_entry (fetch + eval)", m("js_entry"), 0, m("js_entry"));
  if (has("js_entry") && inlineStart !== undefined)
    seg("webview: inline script → js_entry (module graph eval)", "inline_script", "js_entry");
  if (nav?.responseEnd) {
    push(
      "nav: start → responseEnd (network to HTML)",
      nav.responseEnd,
      0,
      nav.responseEnd,
    );
    push(
      "nav: responseEnd → js_entry (scripts fetch+eval)",
      m("js_entry") - nav.responseEnd,
      nav.responseEnd,
      m("js_entry"),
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
  seg("react: boot resolved → Shell committed", "boot_resolved", "shell_committed");
  seg("react: boot resolved → mount effect", "boot_resolved", "mount_effect");
  seg("window: Shell committed → first painted frame", "shell_committed", "workspace_painted");
  // Split that window into vsync vs occupancy, then style+layout, then
  // paint+composite (marks produced by Boot.tsx's rAF chain + forceLayoutFlush
  // + the setTimeout(0) occupancy probe).
  if (has("shell_committed", "frame1_task0")) {
    push(
      "ws: Shell committed → next task (main-thread busy?)",
      m("frame1_task0") - m("shell_committed"),
    );
  }
  if (has("shell_committed", "frame1_start")) {
    push(
      "ws: Shell committed → frame1 start (vsync wait + sched)",
      m("frame1_start") - m("shell_committed"),
    );
  }
  if (has("frame1_start", "frame1_layout", "workspace_painted")) {
    push(
      "ws: frame1 style+layout (forced flush)",
      m("frame1_layout") - m("frame1_start"),
    );
    push(
      "ws: frame1 layout → painted (paint+composite)",
      m("workspace_painted") - m("frame1_layout"),
    );
  }
  // rAF cadence right after boot — a gap > ~17 ms is a dropped-vsync frame.
  for (let i = 2; i <= 5; i++) {
    const from = m(`raf_frame${i - 1}`);
    const to = m(`raf_frame${i}`);
    if (from !== undefined && to !== undefined && to > from)
      push(`ws: rAF frame${i - 1}→${i} inter-arrival`, to - from);
  }
  if (has("show_resolved", "workspace_painted"))
    push(
      "window: shown → first painted frame",
      m("workspace_painted") - m("show_resolved"),
    );
  if (has("shell_committed", "editor_chunk_loaded"))
    push(
      "react: Shell committed → editor chunk loaded",
      m("editor_chunk_loaded") - m("shell_committed"),
    );
  if (has("shell_committed", "editor_committed"))
    push(
      "react: Shell committed → editor committed",
      m("editor_committed") - m("shell_committed"),
    );
  if (has("shell_committed", "fonts_ready"))
    push(
      "window: Shell committed → fonts ready",
      m("fonts_ready") - m("shell_committed"),
    );
  if (has("workspace_painted", "editor_committed"))
    push(
      "react: workspace painted → editor committed",
      m("editor_committed") - m("workspace_painted"),
    );
  if (inlineStart !== undefined && has("workspace_painted"))
    push(
      "window: inline script → painted",
      m("workspace_painted") - inlineStart,
    );
  if (m("workspace_painted") !== undefined)
    push(
      "TTI (webview): nav start → painted",
      m("workspace_painted"),
      0,
      m("workspace_painted"),
    );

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

  // Clock bridge: convert webview marks onto the spawn timeline instead of
  // estimating the missing gap from an IPC duration (the old estimate was off
  // by ~127 ms because `nav_started` is CEF admission, not page nav start).
  // Two reads give the residual spread — how much of the conversion is IPC
  // latency rather than clock skew.
  let anchor: ClockAnchor | undefined;
  const residuals: number[] = [];
  for (let i = 0; i < 2; i++) {
    try {
      const a = await invoke<ClockAnchor>("get_clock_anchor");
      if (!a.process_epoch_ms) break;
      anchor = a;
      residuals.push(
        performance.timeOrigin +
          performance.now() -
          (a.process_epoch_ms + a.uptime_ms),
      );
    } catch {
      break; // older backend without the command
    }
  }
  const clockResidualMs = residuals[0];
  const clockJitterMs =
    residuals.length > 1 ? Math.abs(residuals[1] - residuals[0]) : undefined;
  // A cross-domain subtraction is only reported inside the residual; beyond
  // that the report says "unavailable" instead of inventing a number.
  const anchored =
    clockResidualMs !== undefined && Math.abs(clockResidualMs) <= 5;

  const rust = (name: string): number | undefined => {
    const us = meta.timings?.[`rust:${name}`];
    return us === undefined ? undefined : us / 1000;
  };
  const setupEnter = rust("setup_enter");
  const setupExit = rust("setup_exit");
  const runtimeConfigured = rust("runtime_configured");
  const builderReady = rust("builder_ready");
  const windowReady = rust("window_ready");
  const navStarted = rust("nav_started");
  const pageNavBegan = rust("page_nav_began");
  const pageLoadStarted = rust("page_load_started");
  const pageLoadFinished = rust("page_load_finished");
  const windowMapped = rust("window_mapped");
  const windowShown = rust("window_shown");
  const gap = (
    label: string,
    from: number | undefined,
    to: number | undefined,
  ) => {
    if (from !== undefined && to !== undefined && to >= from)
      push(label, to - from);
  };
  // The old "spawn → setup_enter" bucket is now three rows: runtime config,
  // plugin/handler registration, and CEF initialize (`Builder::run`).
  gap("rust: run() → runtime configured (args, settings)", 0, runtimeConfigured);
  gap(
    "rust: runtime configured → builder ready (plugins, handlers)",
    runtimeConfigured,
    builderReady,
  );
  gap(
    "rust: builder ready → setup_enter (CEF initialize)",
    builderReady,
    setupEnter,
  );
  gap("rust: setup_enter → setup_exit (setup body)", setupEnter, setupExit);
  gap("rust: setup_exit → window_ready", setupExit, windowReady);
  gap(
    "rust: window_ready → nav_started (CEF app navigation admitted)",
    windowReady,
    navStarted,
  );
  gap(
    "rust: nav_started → page_load_started (admission → OnLoadStart)",
    navStarted,
    pageLoadStarted,
  );
  gap(
    "rust: page_load_started → page_nav_began (OnLoadStart vs loading state)",
    pageLoadStarted,
    pageNavBegan,
  );
  gap(
    "rust: page_load_started → page_load_finished (document load)",
    pageLoadStarted,
    pageLoadFinished,
  );
  gap("rust: window_mapped → window_shown (focus)", windowMapped, windowShown);
  if (anchor?.exec_to_main_ms != null) {
    push(
      "rust: exec → run() (procfs, ±10 ms)",
      anchor.exec_to_main_ms,
    );
  }
  const painted = m("workspace_painted");
  const paintedSpawn =
    anchor && painted !== undefined
      ? performance.timeOrigin + painted - anchor.process_epoch_ms
      : undefined;
  if (anchored && paintedSpawn !== undefined) {
    // Headline: what the user waits from launch. The webview-only number
    // excludes exec→run and all of Rust setup.
    push("TTI (process, anchored): spawn → painted", paintedSpawn);
    if (windowMapped !== undefined) {
      gap(
        "rust: window_mapped → first paint (anchored)",
        windowMapped,
        paintedSpawn,
      );
    }
    if (pageLoadFinished !== undefined) {
      gap(
        "rust: page_load_finished → first paint (anchored)",
        pageLoadFinished,
        paintedSpawn,
      );
    }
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
  const longTaskWindowMs = longTasksInWindow.reduce((s, t) => s + t.duration, 0);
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
  const longTaskTotalMs = bootLongTasks.reduce((s, t) => s + t.duration, 0);

  // Unified spawn timeline — JS marks converted with the clock anchor, so
  // overlap between Rust setup and webview startup is visible instead of
  // inferred from two clocks that disagree by ~127 ms.
  const timeline: { mark: string; spawn: number; source: "js" | "rust" }[] = [];
  for (const [key, us] of Object.entries(meta.timings ?? {})) {
    if (key.startsWith("rust:")) {
      timeline.push({ mark: key.slice(5), spawn: us / 1000, source: "rust" });
    }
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

  console.table(rows);
  if (has("js_entry") && m("workspace_painted") !== undefined) {
    console.log(
      `[boot] status=${meta.status} · nav→paint ${m("workspace_painted").toFixed(0)} ms · nav→js_entry ${m("js_entry").toFixed(0)} ms · invoke round-trip ${(m("boot_resolved") - m("loader_start")).toFixed(0)} ms · Shell commit→paint ${(m("workspace_painted") - m("shell_committed")).toFixed(0)} ms`,
    );
  }
  interface PerformanceWithMemory extends Performance {
    memory?: {
      usedJSHeapSize: number;
      totalJSHeapSize: number;
      jsHeapSizeLimit: number;
    };
  }
  const perfWithMemory = "memory" in performance
    ? (performance as PerformanceWithMemory).memory
    : undefined;
  const memory = perfWithMemory;
  // Rank single-segment webview rows only. A row whose interval contains
  // another row's interval is a composite that re-labels work already counted
  // — the old table's #1 (`page_load_finished → window_mapped`) was JS eval +
  // React, not a compositor stall.
  const segments = rows.filter(
    (r) =>
      r.from !== undefined &&
      r.to !== undefined &&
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
          o.from! >= r.from! - 1 &&
          o.to! <= r.to! + 1 &&
          o.to! - o.from! < r.to! - r.from!,
      ),
  );
  const bottlenecks = [...leaves].sort((a, b) => b.ms - a.ms).slice(0, 3);

  // Renderer string separates a real GPU path from a software fallback: a
  // failed DRI open (MESA "Permission denied") shows up here, not in timings.
  let gpuRenderer: string | undefined;
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    gpuRenderer = gl
      ? String(
          info
            ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER),
        )
      : undefined;
  } catch {
    gpuRenderer = undefined;
  }

  const lines = [
    "# Boot / TTI report",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    `- build: ${
      import.meta.env.DEV
        ? "dev (unbundled)"
        : __VITE_BENCH__
          ? "bench (VITE_BENCH=1, prod-minified)"
          : "release"
    }`,
    `- vault status: ${meta.status} (${meta.note_count} notes)`,
    "- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview",
    "  nav→paint (JS only) and process spawn→paint (what launch feels like)",
    `- single launch, not a distribution — a p95 needs N cold starts`,
    `- clock: residual ${
      clockResidualMs === undefined
        ? "n/a (no anchor)"
        : `${clockResidualMs.toFixed(1)} ms, jitter ${clockJitterMs?.toFixed(1) ?? "n/a"} ms`
    } → cross-domain rows ${anchored ? "valid" : "unavailable"}`,
    `- exec → run(): ${anchor?.exec_to_main_ms != null ? `${anchor.exec_to_main_ms} ms (procfs, ±10 ms)` : "n/a"}`,
    `- machine: ${navigator.hardwareConcurrency ?? "?"} threads, dpr ${window.devicePixelRatio}`,
    `- gpu: ${gpuRenderer ?? "unavailable"}`,
    ...(memory
      ? [
          `- js heap: ${(memory.usedJSHeapSize / 1024 / 1024).toFixed(1)} MiB used / ${(memory.totalJSHeapSize / 1024 / 1024).toFixed(1)} MiB allocated (limit: ${(memory.jsHeapSizeLimit / 1024 / 1024).toFixed(0)} MiB)`,
        ]
      : []),
    "",
    "## Critical Path & Actionable Bottlenecks",
    "",
    "Single-segment webview rows only — composite rows that contain another",
    "row are excluded, because they re-label work counted below.",
    "",
    "| Critical Phase | Duration (ms) | Status | Guidance |",
    "|---|---|---|---|",
    ...bottlenecks.map((b) => {
      let status = "OK";
      let guidance = "Within acceptable target";
      if (b.ms > 200) {
        status = "⚠ HIGH BOTTLENECK";
        if (b.phase.includes("js_entry")) {
          guidance = "Entry chunk bytes + what must parse/eval before mount";
        } else if (b.phase.includes("Shell committed → first painted")) {
          guidance = "Large DOM tree / CSS layout cost on first frame";
        } else if (b.phase.includes("invoke(boot)")) {
          guidance = "Backend index or flat tree binary serialization cost";
        } else {
          guidance = "Review CPU overhead in this critical window";
        }
      } else if (b.ms > 50) {
        status = "WATCH";
        guidance = "Monitor under larger vaults or cold cache";
      }
      return `| ${b.phase} | ${b.ms.toFixed(1)} | ${status} | ${guidance} |`;
    }),
    "",
    "## End-to-end breakdown",
    "",
    "| phase | ms |",
    "|---|---|",
    ...rows.map((r) => `| ${r.phase} | ${r.ms.toFixed(1)} |`),
    "",
    "## Spawn timeline (one clock, both domains)",
    "",
    "Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process",
    "start (`PROCESS_START` + procfs exec gap). Overlaps are real here.",
    "",
    ...(anchor
      ? [
          "| spawn ms | mark | source |",
          "|---|---|---|",
          ...timeline.map(
            (t) => `| ${t.spawn.toFixed(1)} | ${t.mark} | ${t.source} |`,
          ),
        ]
      : ["Clock anchor unavailable — timeline omitted."]),
    "",
    "## Rust boot phases (from BootResult.timings)",
    "",
    "`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);",
    "other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.",
    "",
    "| phase | ms |",
    "|---|---|",
    ...Object.entries(meta.timings ?? {})
      .filter(([k]) => k.startsWith("rust:"))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, us]) => `| ${k.slice(5)} | ${(us / 1000).toFixed(2)} |`),
    "",
    "| process_to_invoke (spawn→boot invoke) | ms |",
    "|---|---|",
    ...(meta.timings?.process_to_invoke !== undefined
      ? [
          `| process_to_invoke | ${(meta.timings.process_to_invoke / 1000).toFixed(2)} |`,
        ]
      : []),
    ...(meta.timings?.invoke_wait_on_preboot_us !== undefined
      ? [
          `| invoke_wait_on_preboot (mutex only) | ${(meta.timings.invoke_wait_on_preboot_us / 1000).toFixed(2)} |`,
        ]
      : []),
    ...(meta.timings?.tree_rows_omitted !== undefined
      ? [
          `| tree_rows_omitted (slim boot) | ${meta.timings.tree_rows_omitted} rows |`,
        ]
      : []),
    "",
    "## Main-Thread Long Tasks during Boot (>50ms)",
    "",
    `- tasks: ${bootLongTasks.length} · total ${longTaskTotalMs.toFixed(0)} ms`,
    `- inside js_entry → painted: ${longTasksInWindow.length} tasks, ${longTaskWindowMs.toFixed(0)} ms`,
    "",
    ...(bootLongTasks.length > 0
      ? [
          "| task # | start offset (ms) | duration (ms) | attribution |",
          "|---|---|---|---|",
          ...bootLongTasks.map(
            (t, i) =>
              `| task ${i + 1} | +${t.startTime.toFixed(1)} | ${t.duration.toFixed(1)} | ${t.attribution} |`,
          ),
        ]
      : ["Zero main-thread long tasks (>50ms) observed during boot."]),
    "",
    "## Navigation & top resources",
    "",
    `- domContentLoadedEventEnd: ${nav?.domContentLoadedEventEnd?.toFixed(0) ?? "n/a"} ms`,
    `- loadEventEnd: ${nav?.loadEventEnd?.toFixed(0) ?? "n/a"} ms`,
    `- resource timing entries: ${resources.length}${
      resources.length === 0
        ? " (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)"
        : ""
    }`,
    `- script bytes before paint: ${(
      resources
        .filter(
          (r) =>
            r.initiatorType === "script" &&
            (painted === undefined || r.responseEnd <= painted),
        )
        .reduce((s, r) => s + (r.decodedBodySize || r.transferSize || 0), 0) / 1024
    ).toFixed(0)} KiB decoded`,
    `- delivery: ${["cache", "network"]
      .map(
        (kind) =>
          `${kind} ${
            resources.filter((r) => (r.deliveryType ?? "unknown") === kind)
              .length
          }`,
      )
      .join(" · ")} · unknown ${
      resources.filter((r) => r.deliveryType === undefined).length
    }`,
    "",
    "| resource | type | decoded KiB | transfer KiB | delivery | duration ms |",
    "|---|---|---|---|---|---|",
    ...(bootResources.length
      ? bootResources.map((r) => {
          const rawName = r.name.split("?")[0];
          const name = basename(rawName) || rawName;
          const type = r.initiatorType || "resource";
          const decoded = (r.decodedBodySize / 1024).toFixed(0);
          const transfer = (r.transferSize / 1024).toFixed(0);
          return `| ${name} | ${type} | ${decoded} | ${transfer} | ${r.deliveryType ?? "?"} | ${r.duration.toFixed(1)} |`;
        })
      : ["| _none_ | | | | | |"]),
    "",
  ];
  const md = lines.join("\n");
  return { rows, md };
}

export async function writeTtiReport(meta: TtiBootMeta): Promise<void> {
  lastMeta = meta;
  if (reported) return;
  reported = true;

  try {
    const { md } = await buildTtiReportData(meta);
    const path = await invoke<string>("write_dev_report", {
      fileName: "tti-report.md",
      contents: md,
    });
    console.info(`[tti] report written to ${path}`);
  } catch (err) {
    console.error("[tti] report write failed:", err);
  }
}

export const ttiBenchSpec: DirectSpec = {
  run: async () => {
    const meta = lastMeta ?? {
      status: "boot-cached",
      note_count: 0,
      timings: {},
    };
    const notes: string[] = [];
    const { rows: ttiRows, md } = await buildTtiReportData(meta);
    try {
      const path = await invoke<string>("write_dev_report", {
        fileName: "tti-report.md",
        contents: md,
      });
      notes.push(`report written to ${path}`);
    } catch (err) {
      notes.push(
        `write_dev_report: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const statRows: StatRow[] = ttiRows.map((r) => ({
      tier: "boot",
      phase: r.phase,
      n: 1,
      meanMs: r.ms,
      p50Ms: r.ms,
      p95Ms: r.ms,
      maxMs: r.ms,
      kind: "mount",
    }));
    return { rows: statRows, notes };
  },
};
