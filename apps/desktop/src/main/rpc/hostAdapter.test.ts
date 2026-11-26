import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const mocks = vi.hoisted(() => ({ handle: vi.fn() }));

vi.mock("electron", () => ({
  app: { isPackaged: true, getLocale: () => "en" },
  BrowserWindow: class {},
  clipboard: {},
  ClipboardItem: class {},
  dialog: {},
  nativeImage: {},
  session: { defaultSession: {} },
  shell: {},
}));
vi.mock("../lifecycle", () => ({ handleFlushAndClose: vi.fn() }));
vi.mock("../coreHost", () => ({ coreHost: { activeVaultPath: null } }));
vi.mock("../spellcheck", () => ({ applySessionSpellcheckLanguages: vi.fn() }));
vi.mock("../widgetScheme", () => ({
  mintWidget: vi.fn(),
  widgetUrl: vi.fn(),
}));
vi.mock("./benchSession", () => ({ benchSession: { handle: mocks.handle } }));

import { benchSession } from "./benchSession";
import { handleHostCommand, isHostCommand } from "./hostAdapter";

describe("host_bench_session dispatch", () => {
  it("is registered as a host command", () => {
    expect(isHostCommand("host_bench_session")).toBe(true);
  });

  it("routes the action and current window to the bench session", async () => {
    mocks.handle.mockReturnValue(true);
    const window = { id: 1 } as unknown as BrowserWindow;

    await expect(
      handleHostCommand("host_bench_session", { action: "start" }, window),
    ).resolves.toBe(true);
    expect(benchSession.handle).toHaveBeenCalledWith(
      { action: "start" },
      window,
    );
  });

  it("propagates the dev/bench guard rejection to the RPC caller", async () => {
    mocks.handle.mockImplementation(() => {
      throw new Error("dev and VITE_BENCH builds only");
    });

    await expect(
      handleHostCommand("host_bench_session", { action: "start" }, null),
    ).rejects.toThrow(/dev and VITE_BENCH builds only/);
  });
});
