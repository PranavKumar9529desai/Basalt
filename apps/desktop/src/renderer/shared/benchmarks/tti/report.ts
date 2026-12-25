import { getLiveEndpoints } from "../../session/liveEndpoints";
import { expectSuccess } from "@workspace/platform";
import { basename } from "@workspace/utils/pure";
import type { DirectSpec } from "@workspace/benchmarks/spec";
import type { StatRow } from "@workspace/benchmarks/harness";

import {
  bootLongTasks,
  closeBootTtiWindow,
  marks,
  RUST_PREFIX,
  rustKeyName,
  usToMs,
} from "./marks";
import { deriveTti, type TtiBootMeta, type TtiRow } from "./rows";

/**
 * Markdown assembly for the TTI report, plus the palette entry that writes it.
 *
 * Everything numeric comes from `deriveTti`; this file owns only the shape of
 * the report. It is written to the temp reports dir via `write_dev_report`, so
 * a prod run needs no devtools open (devtools inflate the measurement).
 */

/** One report per session — StrictMode double-mounts must not double-write. */
let reported = false;
let lastMeta: TtiBootMeta | null = null;

export type { TtiBootMeta } from "./rows";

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
    marks.editor_chunk_loaded !== undefined &&
    marks.editor_committed === undefined
  ) {
    const deadline = performance.now() + 600;
    const { promise, resolve } = Promise.withResolvers<void>();
    const poll = setInterval(() => {
      if (
        marks.editor_committed !== undefined ||
        performance.now() > deadline
      ) {
        clearInterval(poll);
        resolve();
      }
    }, 25);
    await promise;
  }

  const d = await deriveTti(meta);
  closeBootTtiWindow();
  const painted = d.painted;

  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  // deliveryType is Chromium-only and absent from older lib.dom typings.
  const resources = performance.getEntriesByType(
    "resource",
  ) as (PerformanceResourceTiming & {
    deliveryType?: string;
  })[];
  const bootResources = [...resources]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 10);

  console.table(d.rows);
  const webviewTti = d.rows.find((r) => r.phase.startsWith("TTI (webview)"));
  const processTti = d.rows.find((r) => r.phase.startsWith("TTI (process"));
  if (webviewTti) {
    console.log(
      `[boot] status=${meta.status} · nav→paint ${webviewTti.ms.toFixed(0)} ms · spawn→paint ${
        d.anchored && processTti ? processTti.ms.toFixed(0) : "unavailable"
      } ms`,
    );
  }

  interface PerformanceWithMemory extends Performance {
    memory?: {
      usedJSHeapSize: number;
      totalJSHeapSize: number;
      jsHeapSizeLimit: number;
    };
  }
  const memory =
    "memory" in performance
      ? (performance as PerformanceWithMemory).memory
      : undefined;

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
    // The boot path no longer opens the cache, so a warm boot resolves before
    // the count is known; 0 here means "not reported", not "empty vault".
    `- vault status: ${meta.status}${meta.note_count > 0 ? ` (${meta.note_count} notes)` : ""}`,
    "- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview",
    "  nav→paint (JS only) and process spawn→paint (what launch feels like)",
    "- single launch, not a distribution — a p95 needs N cold starts",
    `- clock: residual ${
      d.residualMs === undefined
        ? "n/a (no anchor)"
        : `${d.residualMs.toFixed(1)} ms, jitter ${d.jitterMs?.toFixed(1) ?? "n/a"} ms`
    } → cross-domain rows ${d.anchored ? "valid" : "unavailable"}`,
    `- exec → run(): ${d.anchor?.exec_to_main_ms != null ? `${d.anchor.exec_to_main_ms} ms (procfs, ±10 ms)` : "n/a"}`,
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
    ...d.bottlenecks.map((b) => {
      let status = "OK";
      let guidance = "Within acceptable target";
      if (b.ms > 200) {
        status = "⚠ HIGH BOTTLENECK";
        if (b.phase.includes("js_entry")) {
          guidance = "Entry chunk bytes + what must parse/eval before mount";
        } else if (b.phase.includes("frame1 start")) {
          guidance =
            "No compositor frame: window hidden, off-workspace or occluded";
        } else if (b.phase.includes("layout done")) {
          guidance = "DOM tree / CSS layout cost of the committed shell";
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
    ...d.rows.map((r) => `| ${r.phase} | ${r.ms.toFixed(1)} |`),
    "",
    "## Spawn timeline (one clock, both domains)",
    "",
    "Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process",
    "start (`PROCESS_START` + procfs exec gap). Overlaps are real here.",
    "",
    ...(d.anchor
      ? [
          "| spawn ms | mark | source |",
          "|---|---|---|",
          ...d.timeline.map(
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
      .filter(([k]) => k.startsWith(RUST_PREFIX))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, us]) => `| ${rustKeyName(k)} | ${usToMs(us).toFixed(2)} |`),
    "",
    "| process_to_invoke (spawn→boot invoke) | ms |",
    "|---|---|",
    ...(meta.timings?.process_to_invoke !== undefined
      ? [
          `| process_to_invoke | ${usToMs(meta.timings.process_to_invoke).toFixed(2)} |`,
        ]
      : []),
    ...(meta.timings?.invoke_wait_on_preboot_us !== undefined
      ? [
          `| invoke_wait_on_preboot (mutex only) | ${usToMs(meta.timings.invoke_wait_on_preboot_us).toFixed(2)} |`,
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
    `- tasks: ${bootLongTasks.length} · total ${d.longTaskTotalMs.toFixed(0)} ms`,
    `- inside js_entry → painted: ${d.longTasksInWindow} tasks, ${d.longTaskWindowMs.toFixed(0)} ms`,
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
        .reduce((s, r) => s + (r.decodedBodySize || r.transferSize || 0), 0) /
      1024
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
  return {
    rows: d.rows.map(({ phase, ms }: TtiRow) => ({ phase, ms })),
    md,
  };
}

export async function writeTtiReport(meta: TtiBootMeta): Promise<void> {
  lastMeta = meta;
  if (reported) return;
  reported = true;

  try {
    const { md } = await buildTtiReportData(meta);
    const path = await getLiveEndpoints().queries
      .write_dev_report({
        file_name: "tti-report.md",
        contents: md,
      })
      .then(expectSuccess);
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
      const path = await getLiveEndpoints().queries
        .write_dev_report({
          file_name: "tti-report.md",
          contents: md,
        })
        .then(expectSuccess);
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
      // One cold-start measurement, not a percentile: point rows appear in
      // verdicts and summary without a low-confidence warning.
      kind: "point",
    }));
    return { rows: statRows, notes };
  },
};
