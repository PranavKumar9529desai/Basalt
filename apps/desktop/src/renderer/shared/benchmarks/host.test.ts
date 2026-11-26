import { invoke } from "@workspace/platform";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopBenchHost, settleBenchHost } from "./host";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@workspace/platform", () => ({ invoke: invokeMock }));

describe("settleBenchHost", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined);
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
});

describe("DesktopBenchHost", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined);
  });

  it("starts the host session and settles before the first surface", async () => {
    const host = new DesktopBenchHost();
    await host.onSessionStart();
    expect(invokeMock).toHaveBeenCalledWith("host_bench_session", {
      action: "start",
    });
  });

  it("ends the session even when the host rejected the start", async () => {
    invokeMock.mockRejectedValueOnce(new Error("non-bench build"));
    const host = new DesktopBenchHost();
    await host.onSessionStart();
    await host.onSessionEnd();
    const actions = invokeMock.mock.calls.map((call) => call[1]?.action);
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
      const actions = invokeMock.mock.calls.map((call) => call[1]?.action);
      expect(actions).toEqual(["trim", "trim"]);
      expect(gc).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("runs without a gc global and tolerates a rejecting host", async () => {
    invokeMock.mockRejectedValue(new Error("host unavailable"));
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

// Keep the real import referenced so type-checking catches a broken platform
// export even when the mock is in effect.
void invoke;
