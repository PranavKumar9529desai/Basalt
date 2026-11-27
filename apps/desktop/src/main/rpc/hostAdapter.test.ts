import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const mocks = vi.hoisted(() => ({ handle: vi.fn(), call: vi.fn(), openPath: vi.fn() }));

vi.mock("electron", () => ({
  app: { isPackaged: true, getLocale: () => "en" },
  BrowserWindow: class {},
  clipboard: {},
  ClipboardItem: class {},
  dialog: {},
  nativeImage: {},
  session: { defaultSession: {} },
  shell: { openPath: mocks.openPath },
}));
vi.mock("../lifecycle", () => ({ handleFlushAndClose: vi.fn() }));
vi.mock("../coreHost", () => ({ coreHost: { activeVaultPath: null, call: mocks.call } }));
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

describe("open_in_system dispatch", () => {
  it("validates via resolve_system_open_path in core before shell.openPath", async () => {
    mocks.call.mockResolvedValue("/vault/diagram.png");
    mocks.openPath.mockResolvedValue("");

    await expect(
      handleHostCommand("open_in_system", { path: "diagram.png" }, null),
    ).resolves.toBe("");
    expect(mocks.call).toHaveBeenCalledWith("resolve_system_open_path", {
      path: "diagram.png",
    });
    expect(mocks.openPath).toHaveBeenCalledWith("/vault/diagram.png");
  });

  it("propagates core validation errors without calling shell.openPath", async () => {
    mocks.openPath.mockClear();
    mocks.call.mockRejectedValue(new Error("refusing to open executable-capable file"));

    await expect(
      handleHostCommand("open_in_system", { path: "run.sh" }, null),
    ).rejects.toThrow("refusing to open executable-capable file");
    expect(mocks.openPath).not.toHaveBeenCalled();
  });
});
