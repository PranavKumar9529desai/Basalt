import { beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopBenchHost, settleBenchHost } from "./host";

const { benchSessionMock } = vi.hoisted(() => ({
  benchSessionMock: vi.fn(),
}));
vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  // The bench host reaches the host command through the shared endpoint
  // tables, so stub their construction rather than the legacy namespace.
  createEndpointTables: () => ({
    hostCommands: { host_bench_session: benchSessionMock },
  }),
}));

const failed = {
  ok: false as const,
  error: {
    code: "request_failed" as const,
    endpoint: "host_bench_session",
    message: "host unavailable",
  },
};

describe("settleBenchHost", () => {
  beforeEach(() => {
    benchSessionMock.mockReset();
  });

  it("waits two animation frames", async () => {
    const frame = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frame();
      cb(0);
      return 1;
    });
    try {
      await settleBenchHost();
      expect(frame).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back when requestAnimationFrame is suppressed by the compositor", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    vi.stubGlobal("requestAnimationFrame", () => 42);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    try {
      const pending = settleBenchHost();
      await vi.advanceTimersByTimeAsync(200);
      await pending;
      expect(cancel).toHaveBeenCalledWith(42);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("DesktopBenchHost", () => {
  beforeEach(() => {
    benchSessionMock.mockReset();
    benchSessionMock.mockResolvedValue({ ok: true, value: undefined });
  });

  it("starts the host session and settles before the first surface", async () => {
    const host = new DesktopBenchHost();
    await host.onSessionStart();
    expect(benchSessionMock).toHaveBeenCalledWith({ action: "start" });
  });

  it("ends the session even when the host rejected the start", async () => {
    benchSessionMock.mockResolvedValueOnce(failed);
    const host = new DesktopBenchHost();
    await host.onSessionStart();
    await host.onSessionEnd();
    const actions = benchSessionMock.mock.calls.map((call) => call[0]?.action);
    expect(actions).toEqual(["start", "end"]);
  });

  it("trims only at entry/session boundaries and collects V8 GC when exposed", async () => {
    const gc = vi.fn();
    vi.stubGlobal("gc", gc);
    try {
      const host = new DesktopBenchHost();
      await host.quiesce("tier");
      await host.quiesce("entry");
      await host.quiesce("session");
      const actions = benchSessionMock.mock.calls.map((call) => call[0]?.action);
      expect(actions).toEqual(["trim", "trim"]);
      expect(gc).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("runs without a gc global and tolerates a rejecting host", async () => {
    benchSessionMock.mockResolvedValue(failed);
    const host = new DesktopBenchHost();
    await expect(host.quiesce("entry")).resolves.toBeUndefined();
  });

  it("notifies the entry callbacks around a surface", async () => {
    const begin = vi.fn();
    const finish = vi.fn();
    const host = new DesktopBenchHost({
      onEntryBegin: begin,
      onEntryFinish: finish,
    });
    const entry = { id: "search", name: "Search modal" };
    host.onEntryStart(entry);
    await host.onEntryEnd(entry);
    expect(begin).toHaveBeenCalledWith(entry);
    expect(finish).toHaveBeenCalledWith("search");
  });
});
