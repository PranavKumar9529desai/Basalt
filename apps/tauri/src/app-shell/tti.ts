import { invoke } from "@tauri-apps/api/core";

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
/** One report per session — StrictMode double-mounts must not double-write. */
let reported = false;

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

export async function writeTtiReport(meta: TtiBootMeta): Promise<void> {
  if (reported) return;
  reported = true;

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
  // nav start ≈ the inline-script stamp (index.html). Falls back to js_entry
  // when the script is absent (e.g. unit tests).
  const bootStart = window.__basaltStart ?? m("js_entry");
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  const rows: { phase: string; ms: number }[] = [];
  const push = (phase: string, ms: number | undefined) => {
    if (ms !== undefined && Number.isFinite(ms)) rows.push({ phase, ms });
  };

  if (has("js_entry"))
    push(
      "webview: nav → js_entry (bundle fetch+eval)",
      m("js_entry") - bootStart,
    );
  if (nav?.responseEnd) {
    // Split the bundle window at the document-response boundary: everything
    // before responseEnd is network; after it, the module graph fetch+eval.
    push("nav: start → responseEnd (network to HTML)", nav.responseEnd);
    push(
      "nav: responseEnd → js_entry (scripts fetch+eval)",
      m("js_entry") - nav.responseEnd,
    );
    push(
      "nav: DCL → loadEvent",
      nav.loadEventEnd - nav.domContentLoadedEventEnd,
    );
  }
  if (has("js_entry", "loader_start"))
    push("webview: js entry → loader start", m("loader_start") - m("js_entry"));
  if (has("js_entry", "pending_shown"))
    push(
      "loader: splash → 'Loading vault…' spinner",
      m("pending_shown") - m("js_entry"),
    );
  if (has("pending_shown", "boot_resolved"))
    push(
      "loader: 'Loading vault…' visible",
      m("boot_resolved") - m("pending_shown"),
    );
  if (has("loader_start", "boot_resolved"))
    push(
      "loader: invoke(boot) round-trip",
      m("boot_resolved") - m("loader_start"),
    );
  if (has("boot_resolved", "shell_committed"))
    push(
      "react: boot resolved → Shell committed",
      m("shell_committed") - m("boot_resolved"),
    );
  if (has("boot_resolved", "mount_effect"))
    push(
      "react: boot resolved → mount effect",
      m("mount_effect") - m("boot_resolved"),
    );
  if (has("shell_committed", "workspace_painted"))
    push(
      "window: Shell committed → first painted frame",
      m("workspace_painted") - m("shell_committed"),
    );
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
  if (m("workspace_painted") !== undefined)
    push(
      "loader total visible: splash → painted",
      m("workspace_painted") - bootStart,
    );
  if (m("workspace_painted") !== undefined)
    push("TTI (webview): nav start → painted", m("workspace_painted"));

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
    const nav = await invoke<Record<string, number>>("get_nav_marks");
    if (meta.timings) Object.assign(meta.timings, nav);
  } catch {
    // older backend without the command — keep boot-time stamps
  }

  const rust = (name: string): number | undefined => {
    const us = meta.timings?.[`rust:${name}`];
    return us === undefined ? undefined : us / 1000;
  };
  const setupEnter = rust("setup_enter");
  const setupExit = rust("setup_exit");
  const windowReady = rust("window_ready");
  const navStarted = rust("nav_started");
  const pageNavBegan = rust("page_nav_began");
  const pageLoadStarted = rust("page_load_started");
  const pageLoadFinished = rust("page_load_finished");
  const windowMapped = rust("window_mapped");
  const windowShown = rust("window_shown");
  const processToInvokeMs = meta.timings?.process_to_invoke
    ? meta.timings.process_to_invoke / 1000
    : undefined;
  const gap = (
    label: string,
    from: number | undefined,
    to: number | undefined,
  ) => {
    if (from !== undefined && to !== undefined && to >= from)
      push(label, to - from);
  };
  gap("rust: spawn → setup_enter (plugins+builder+window ctor)", 0, setupEnter);
  gap("rust: setup_enter → setup_exit (setup body)", setupEnter, setupExit);
  gap("rust: setup_exit → window_ready", setupExit, windowReady);
  // CEF frame-event marks: the app navigation is admitted (on_before_browse)
  // before any load begins; OnLoadStart (page_load_started) follows once the
  // renderer has begun the document fetch.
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
  gap(
    "rust: page_load_finished → window_mapped (compositor map)",
    pageLoadFinished,
    windowMapped,
  );
  gap("rust: window_mapped → window_shown (focus)", windowMapped, windowShown);
  gap(
    "rust: window_shown → boot invoke (JS loader tail)",
    windowShown,
    processToInvokeMs,
  );
  // process_to_invoke is stamped at the boot command handler entry (true
  // spawn → webview-invoke arrival), so this estimate is exact.
  if (
    processToInvokeMs !== undefined &&
    has("loader_start", "workspace_painted")
  ) {
    push(
      "TTI (process est.): spawn → painted",
      processToInvokeMs + (m("workspace_painted") - m("loader_start")),
    );
  }

  console.table(rows);
  if (has("js_entry") && m("workspace_painted") !== undefined) {
    console.log(
      `[boot] status=${meta.status} · loader visible ${(m("workspace_painted") - bootStart).toFixed(0)} ms · bundle fetch+eval ${(m("js_entry") - bootStart).toFixed(0)} ms · invoke round-trip ${(m("boot_resolved") - m("loader_start")).toFixed(0)} ms · Shell commit→paint ${(m("workspace_painted") - m("shell_committed")).toFixed(0)} ms`,
    );
  }

  // Which scripts cost the most (dev: unbundled modules; prod: chunks).
  const resources = performance.getEntriesByType(
    "resource",
  ) as PerformanceResourceTiming[];
  const scripts = resources
    .filter(
      (r) =>
        r.initiatorType === "script" ||
        /\.(js|mjs|ts|tsx|jsx|wasm)(\?|$)/.test(r.name),
    )
    .sort((a, b) => b.transferSize - a.transferSize)
    .slice(0, 8);

  const lines = [
    "# Boot / TTI report",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    `- vault status: ${meta.status} (${meta.note_count} notes)`,
    "- target: <800ms TTI (AGENTS.md)",
    "",
    "## End-to-end",
    "",
    "| phase | ms |",
    "|---|---|",
    ...rows.map((r) => `| ${r.phase} | ${r.ms.toFixed(1)} |`),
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
    "## Navigation & top scripts",
    "",
    `- domContentLoadedEventEnd: ${nav?.domContentLoadedEventEnd?.toFixed(0) ?? "n/a"} ms`,
    `- loadEventEnd: ${nav?.loadEventEnd?.toFixed(0) ?? "n/a"} ms`,
    `- resource timing entries: ${resources.length}${
      resources.length === 0
        ? " (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)"
        : ""
    }`,
    "",
    "| script | KiB | fetch ms |",
    "|---|---|---|",
    ...(scripts.length
      ? scripts.map(
          (r) =>
            `| ${decodeURIComponent(r.name.split("?")[0].split("/").pop() ?? r.name)} | ${(r.transferSize / 1024).toFixed(0)} | ${r.duration.toFixed(1)} |`,
        )
      : ["| _none_ | | |"]),
    "",
  ];
  const md = lines.join("\n");

  try {
    const path = await invoke<string>("write_dev_report", {
      fileName: "tti-report.md",
      contents: md,
    });
    console.info(`[tti] report written to ${path}`);
  } catch (err) {
    console.error("[tti] report write failed:", err);
  }
}
