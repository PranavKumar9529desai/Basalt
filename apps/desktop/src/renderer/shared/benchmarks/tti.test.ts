import { describe, expect, it, vi } from "vitest";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    // The report reads the shared boot endpoint tables; build them from a
    // stub transport so every query routes through `hostCall`.
    createEndpointTables: () => ({ queries: mockQueries() }),
  };
});

// Dynamic import: the module stamps `inline_script`/fonts marks at import
// time, so the performance spy below must exist first.
let now = 0;
vi.spyOn(performance, "now").mockImplementation(() => now);
// jsdom has no navigation timing; the webview always does, and the
// responseEnd split is what makes the composite row detectable.
const NAV_TIMING = {
  responseEnd: 158.1,
  domContentLoadedEventEnd: 431,
  loadEventEnd: 433,
} as unknown as PerformanceNavigationTiming;
vi.spyOn(performance, "getEntriesByType").mockImplementation((type: string) =>
  type === "navigation" ? [NAV_TIMING] : [],
);
const { buildTtiReportData, ttiBenchSpec, ttiMark } = await import("./tti");

/**
 * Regression cover for the three defects the 2026-10-20 prod report exposed:
 * - `nav → js_entry` was `js_entry - __basaltStart` (99.5) instead of the
 *   nav-relative 423.3 — the inline script is not navigation start;
 * - the bottleneck table ranked a composite row that re-labelled JS eval +
 *   React as a compositor stall;
 * - `TTI (process est.)` was inferred from an IPC duration, 127 ms off.
 */
const ANCHOR_EPOCH_OFFSET = 120;

describe("buildTtiReportData", () => {
  it("uses nav-relative marks, leaf bottlenecks and an anchored process TTI", async () => {
    for (const [name, at] of Object.entries({
      inline_script: 320,
      js_entry: 423.3,
      loader_start: 452.5,
      boot_resolved: 453.7,
      shell_committed: 594.2,
      mount_effect: 610,
      layout_done: 620,
      frame1_start: 625,
      workspace_painted: 629,
    })) {
      now = at;
      ttiMark(name);
    }

    hostCall.mockImplementation(async (cmd: string) => {
      if (cmd === "get_clock_anchor")
        return {
          process_epoch_ms: performance.timeOrigin - ANCHOR_EPOCH_OFFSET,
          // Same instant seen by Rust: spawn-relative uptime includes the
          // offset the epoch already carries.
          uptime_ms: now + ANCHOR_EPOCH_OFFSET,
          exec_to_main_ms: 120,
        };
      throw new Error(`unexpected host call ${cmd}`);
    });

    const { md } = await buildTtiReportData({
      status: "loaded_cache",
      note_count: 889,
      // `BootResult.timings` is the only live Rust source; host-lifecycle
      // had no producer after the Electron port.
      timings: { "rust:boot_total": 123_400 },
    });

    // Nav-relative truth: 423.3 from responseEnd → js_entry, and the inline
    // script keeps its own (later) origin.
    expect(md).toContain("| webview: nav → js_entry (fetch + eval) | 423.3 |");
    expect(md).toContain(
      "| webview: inline script → js_entry (module graph eval) | 103.3 |",
    );

    // The bottleneck table ranks the entry-eval segment, not the composite.
    const critical = md.slice(
      md.indexOf("## Critical Path"),
      md.indexOf("## End-to-end"),
    );
    expect(critical).toContain("| nav: responseEnd → js_entry");
    expect(critical).not.toContain("nav → js_entry");

    // Spawn timeline puts both domains on one clock (js marks shifted by the
    // anchor offset used above).
    expect(md).toContain(
      `| ${(423.3 + ANCHOR_EPOCH_OFFSET).toFixed(1)} | js_entry | js |`,
    );
    expect(md).toContain("| 123.4 | boot_total | rust |");

    // Work is priced at the forced layout flush; the rAF wait after it is
    // presentation, reported separately so a frame-starved window cannot
    // inflate the app-work number.
    expect(md).toContain("| ws: mount effect → layout done (forced flush) | 10.0 |");
    expect(md).toContain(
      "| ws: layout done → frame1 start (vsync wait + sched) | 5.0 |",
    );
    expect(md).toContain("| TTI (work): nav start → layout done | 620.0 |");

    // Process TTI is the anchor conversion, not an IPC extrapolation.
    expect(md).toContain(
      `| TTI (process, anchored): spawn → painted | ${(629 + ANCHOR_EPOCH_OFFSET).toFixed(1)} |`,
    );

    // Clock noise never reaches the report as a negative duration.
    expect(md).not.toContain("| -");
  });

  it("emits boot rows as point metrics so they appear in verdicts and summaries", async () => {
    hostCall.mockImplementation(async () => "/tmp/tti-report.md");
    const { rows, notes } = await ttiBenchSpec.run();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.kind === "point" && row.n === 1)).toBe(true);
    expect((notes ?? []).join("\n")).toContain("report written to");
    expect(hostCall).toHaveBeenCalledWith("write_dev_report", {
      file_name: "tti-report.md",
      contents: expect.any(String),
    });
  });

  it("ignores post-boot editor_committed marks once the boot TTI window closes", async () => {
    now = 18_500;
    ttiMark("editor_committed");
    const { md } = await buildTtiReportData({
      status: "cold_boot",
      note_count: 0,
    });
    expect(md).not.toContain("editor committed");
  });
});
