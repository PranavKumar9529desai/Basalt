import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const appState = vi.hoisted(() => ({ isPackaged: true }));

vi.mock("electron", () => ({
  app: {
    get isPackaged() {
      return appState.isPackaged;
    },
  },
  BrowserWindow: class {},
  MessageChannelMain: class {},
  utilityProcess: { fork: vi.fn() },
}));

vi.mock("../coreHost", () => ({
  coreHost: { trim: vi.fn() },
}));

import { coreHost } from "../coreHost";
import {
  BenchSessionController,
  isBenchSessionAllowed,
  shouldExposeBenchGc,
} from "./benchSession";

function makeWindow(initialThrottling = true) {
  const closed: (() => void)[] = [];
  const webContents = {
    backgroundThrottling: initialThrottling,
    isDestroyed: () => false,
  };
  const window = {
    webContents,
    isDestroyed: () => false,
    isMinimized: vi.fn(() => true),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    once: vi.fn((event: string, listener: () => void) => {
      if (event === "closed") closed.push(listener);
    }),
    close: () => closed.forEach((listener) => listener()),
  };
  return window as unknown as BrowserWindow & typeof window;
}

describe("benchSession host RPC", () => {
  const originalBench = process.env.VITE_BENCH;

  beforeEach(() => {
    delete process.env.VITE_BENCH;
    appState.isPackaged = true;
    vi.mocked(coreHost.trim).mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalBench === undefined) delete process.env.VITE_BENCH;
    else process.env.VITE_BENCH = originalBench;
  });

  it("rejects every action in a packaged non-bench build", () => {
    const controller = new BenchSessionController();
    const window = makeWindow();
    expect(isBenchSessionAllowed()).toBe(false);
    for (const action of ["start", "end", "trim"]) {
      expect(() => controller.handle({ action }, window)).toThrow(
        /dev and VITE_BENCH builds only/,
      );
    }
    expect(window.webContents.backgroundThrottling).toBe(true);
    expect(coreHost.trim).not.toHaveBeenCalled();
  });

  it("unthrottles the window without activating it in a VITE_BENCH build", () => {
    process.env.VITE_BENCH = "1";
    const controller = new BenchSessionController();
    const window = makeWindow();

    expect(controller.handle({ action: "start" }, window)).toBe(true);
    expect(isBenchSessionAllowed()).toBe(true);
    expect(window.restore).not.toHaveBeenCalled();
    expect(window.show).not.toHaveBeenCalled();
    expect(window.focus).not.toHaveBeenCalled();
    expect(window.webContents.backgroundThrottling).toBe(false);
    expect(controller.isActive).toBe(true);

    expect(controller.handle({ action: "end" }, null)).toBe(true);
    expect(window.webContents.backgroundThrottling).toBe(true);
    expect(controller.isActive).toBe(false);
  });

  it("allows dev builds and keeps the original throttling across repeated starts", () => {
    appState.isPackaged = false;
    const controller = new BenchSessionController();
    const window = makeWindow(false);

    expect(isBenchSessionAllowed()).toBe(true);
    controller.handle({ action: "start" }, window);
    window.webContents.backgroundThrottling = true;
    controller.handle({ action: "start" }, window);

    expect(window.webContents.backgroundThrottling).toBe(false);
    controller.handle({ action: "end" }, null);
    expect(window.webContents.backgroundThrottling).toBe(false);
  });

  it("restores throttling when the watched window closes mid-session", () => {
    process.env.VITE_BENCH = "1";
    const controller = new BenchSessionController();
    const window = makeWindow();

    controller.handle({ action: "start" }, window);
    window.close();

    expect(window.webContents.backgroundThrottling).toBe(true);
    expect(controller.isActive).toBe(false);
    expect(() => controller.handle({ action: "end" }, null)).not.toThrow();
  });

  it("trims backend memory on demand and rejects unknown actions", () => {
    process.env.VITE_BENCH = "1";
    const controller = new BenchSessionController();

    controller.handle({ action: "trim" }, null);
    expect(coreHost.trim).toHaveBeenCalledOnce();
    expect(() => controller.handle({ action: "explode" }, null)).toThrow(
      /unsupported action/,
    );
  });

  it("tolerates a missing window on start", () => {
    process.env.VITE_BENCH = "1";
    const controller = new BenchSessionController();
    expect(() => controller.handle({ action: "start" }, null)).not.toThrow();
    expect(controller.isActive).toBe(false);
  });

  it("exposes GC only when a bench launcher asks in a dev/bench build", () => {
    const requested = { BASALT_V8_FLAGS: "--js-flags=--expose-gc" };
    expect(shouldExposeBenchGc(requested, true)).toBe(false);
    expect(shouldExposeBenchGc(requested, false)).toBe(true);
    expect(
      shouldExposeBenchGc({ ...requested, VITE_BENCH: "1" }, true),
    ).toBe(true);
    expect(shouldExposeBenchGc({ VITE_BENCH: "1" }, true)).toBe(false);
  });

  it("honors build-time VITE_BENCH in packaged builds without runtime env", async () => {
    const requested = { BASALT_V8_FLAGS: "--js-flags=--expose-gc" };
    process.env.VITE_BENCH = "1";
    vi.resetModules();
    const benchModule = await import("./benchSession");
    delete process.env.VITE_BENCH;

    expect(benchModule.isBenchSessionAllowed()).toBe(true);
    expect(benchModule.shouldExposeBenchGc(requested, true)).toBe(true);
  });
});
