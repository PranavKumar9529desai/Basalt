import { describe, expect, it, vi } from "vitest";
import {
  BenchTrace,
  type BrowserIpcTiming,
  type RustIpcSpan,
} from "../src/openTrace";

describe("BenchTrace", () => {
  it("records sequential and async spans, marks, and correlates Rust IPC spans FIFO", async () => {
    let listener: ((timing: BrowserIpcTiming) => void) | null = null;
    const enableRustTrace = vi.fn(async () => {});
    const rustQueue: RustIpcSpan[] = [
      {
        cmd: "read_file",
        payloadFormat: "text",
        payloadBytes: 4096,
        lockWaitUs: 10,
        diskIoUs: 1200,
        parseUs: 0,
        serializeUs: 300,
        rustTotalUs: 1510,
      },
    ];

    const trace = new BenchTrace();
    trace.configureAdapters({
      enableRustTrace,
      drainRustSpans: async () => rustQueue.splice(0),
      sampleProcessMetrics: async () => [
        { type: "Browser", pid: 100, rssKb: 102400, cpuPercent: 1.5 },
        { type: "Tab", pid: 101, rssKb: 204800, cpuPercent: 4.2 },
      ],
      setIpcTimingListener: (fn) => {
        listener = fn;
      },
    });

    await trace.setEnabled(true);
    expect(enableRustTrace).toHaveBeenCalledWith(true);

    trace.beginWindow({ tier: "10KB", phase: "open-cold", rep: 0 });
    trace.span("sync-work", () => {
      // simulate synchronous work
    });
    await trace.spanAsync("ipc-read", async () => {
      listener?.({ cmd: "read_file", dispatchMs: 10, roundTripMs: 3.0 });
    });
    trace.mark("first-paint");

    const win = await trace.endWindow({ ranges: 12 });
    expect(listener).toBeNull();
    expect(win.tier).toBe("10KB");
    expect(win.phase).toBe("open-cold");
    expect(win.spans.map((s) => s.label)).toEqual(["sync-work", "ipc-read"]);
    expect(win.marks.map((m) => m.label)).toEqual(["first-paint"]);
    expect(win.ipc).toHaveLength(1);
    expect(win.ipc[0]?.rust?.payloadFormat).toBe("text");
    expect(win.ipc[0]?.ipcBridgeOverheadMs).toBeCloseTo(1.49, 2);
    expect(win.extras).toEqual({ ranges: 12 });

    await trace.snapshotOsMetrics("10KB:start");
    await trace.snapshotOsMetrics("10KB:end");
    const report = trace.formatReport("Note Open Trace", { Surface: "note-open" });
    expect(report).toContain("# Note Open Trace");
    expect(report).toContain("4096 (text)");
    expect(report).toContain("Browser");
    expect(report).toContain("OS Resource Deltas (Per Tier)");
    expect(report).toContain("ranges=12");

    await trace.setEnabled(false);
    expect(enableRustTrace).toHaveBeenCalledWith(false);
  });

  it("is a no-op when disabled", async () => {
    const trace = new BenchTrace();
    trace.beginWindow({ tier: "1KB", phase: "open-cold", rep: 0 });
    const out = trace.span("x", () => 42);
    expect(out).toBe(42);
    const win = await trace.endWindow();
    expect(win.totalMs).toBe(0);
    expect(trace.getWindows()).toHaveLength(0);
  });
});
