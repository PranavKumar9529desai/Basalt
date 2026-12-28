import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const mocks = vi.hoisted(() => ({
  handle: vi.fn(),
  call: vi.fn(),
  openPath: vi.fn(),
  trashItem: vi.fn(),
  clipboardRead: vi.fn(),
}));

const updater = vi.hoisted(() => ({
  getState: vi.fn(),
  checkForUpdates: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn(),
  setAutoCheck: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { isPackaged: true, getLocale: () => "en" },
  BrowserWindow: class {},
  clipboard: { read: mocks.clipboardRead },
  ClipboardItem: class {},
  dialog: {},
  nativeImage: {},
  session: { defaultSession: {} },
  shell: { openPath: mocks.openPath, trashItem: mocks.trashItem },
}));
vi.mock("../lifecycle", () => ({ handleFlushAndClose: vi.fn() }));
vi.mock("../coreHost", () => ({ coreHost: { activeVaultRoot: () => null, call: mocks.call } }));
vi.mock("../spellcheck", () => ({ applySessionSpellcheckLanguages: vi.fn() }));
vi.mock("../widgetScheme", () => ({
  mintWidget: vi.fn(),
  widgetUrl: vi.fn(),
}));
vi.mock("./benchSession", () => ({ benchSession: { handle: mocks.handle } }));
vi.mock("../updater", () => ({ getAppUpdater: () => updater }));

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

describe("updater host commands dispatch", () => {
  it("registers every updater endpoint", () => {
    for (const command of [
      "host_update_get_state",
      "host_update_check",
      "host_update_download",
      "host_update_install",
      "host_update_set_auto_check",
    ]) {
      expect(isHostCommand(command), command).toBe(true);
    }
  });

  it("routes state, check, download, install, and auto-check to the updater", async () => {
    const snapshot = { status: "idle" };
    updater.getState.mockReturnValue(snapshot);
    updater.checkForUpdates.mockResolvedValue(snapshot);
    updater.downloadUpdate.mockResolvedValue(snapshot);
    updater.installUpdate.mockResolvedValue(snapshot);
    updater.setAutoCheck.mockReturnValue(snapshot);

    await expect(
      handleHostCommand("host_update_get_state", {}, null),
    ).resolves.toBe(snapshot);
    await expect(
      handleHostCommand("host_update_check", {}, null),
    ).resolves.toBe(snapshot);
    await expect(
      handleHostCommand("host_update_download", {}, null),
    ).resolves.toBe(snapshot);
    await expect(
      handleHostCommand("host_update_install", {}, null),
    ).resolves.toBe(snapshot);
    await expect(
      handleHostCommand("host_update_set_auto_check", { enabled: false }, null),
    ).resolves.toBe(snapshot);

    expect(updater.getState).toHaveBeenCalledOnce();
    expect(updater.checkForUpdates).toHaveBeenCalledWith({ manual: true });
    expect(updater.downloadUpdate).toHaveBeenCalledOnce();
    expect(updater.installUpdate).toHaveBeenCalledOnce();
    expect(updater.setAutoCheck).toHaveBeenCalledWith(false);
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

describe("host_trash_paths dispatch", () => {
  it("prepares, trashes via shell.trashItem, and finalizes", async () => {
    mocks.call.mockReset();
    mocks.trashItem.mockReset();
    mocks.call
      .mockResolvedValueOnce({
        plan_id: "del-1",
        targets: ["/vault/b.md", "/vault/a.md"],
      })
      .mockResolvedValueOnce({ success: true });
    mocks.trashItem.mockResolvedValue(undefined);

    await expect(
      handleHostCommand("host_trash_paths", { paths: ["a.md", "b.md"] }, null),
    ).resolves.toEqual({ success: true });

    expect(mocks.call).toHaveBeenNthCalledWith(1, "prepare_delete_paths", {
      paths: ["a.md", "b.md"],
    });
    expect(mocks.trashItem).toHaveBeenNthCalledWith(1, "/vault/b.md");
    expect(mocks.trashItem).toHaveBeenNthCalledWith(2, "/vault/a.md");
    expect(mocks.call).toHaveBeenNthCalledWith(2, "finalize_delete_paths", {
      plan_id: "del-1",
      trashed_paths: ["/vault/b.md", "/vault/a.md"],
    });
  });

  it("treats ENOENT as already-trashed and finalizes partial failures before rethrowing", async () => {
    mocks.call.mockReset();
    mocks.trashItem.mockReset();
    mocks.call
      .mockResolvedValueOnce({
        plan_id: "del-2",
        targets: ["/vault/gone.md", "/vault/locked.md", "/vault/ok.md"],
      })
      .mockResolvedValueOnce({ success: true });
    mocks.trashItem
      .mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "ENOENT" }))
      .mockRejectedValueOnce(new Error("EACCES: permission denied"))
      .mockResolvedValueOnce(undefined);

    await expect(
      handleHostCommand(
        "host_trash_paths",
        { paths: ["gone.md", "locked.md", "ok.md"] },
        null,
      ),
    ).rejects.toThrow("EACCES: permission denied");

    expect(mocks.call).toHaveBeenNthCalledWith(2, "finalize_delete_paths", {
      plan_id: "del-2",
      trashed_paths: ["/vault/gone.md", "/vault/ok.md"],
    });
  });

  it("throws the original shell.trashItem error when finalize_delete_paths also rejects", async () => {
    mocks.call.mockReset();
    mocks.trashItem.mockReset();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.call
      .mockResolvedValueOnce({
        plan_id: "del-3",
        targets: ["/vault/locked.md"],
      })
      .mockRejectedValueOnce(new Error("finalize failed"));
    mocks.trashItem.mockRejectedValueOnce(new Error("EACCES: permission denied"));

    try {
      await expect(
        handleHostCommand("host_trash_paths", { paths: ["locked.md"] }, null),
      ).rejects.toThrow("EACCES: permission denied");
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("propagates finalize_delete_paths error when shell.trashItem succeeds", async () => {
    mocks.call.mockReset();
    mocks.trashItem.mockReset();
    mocks.call
      .mockResolvedValueOnce({
        plan_id: "del-4",
        targets: ["/vault/ok.md"],
      })
      .mockRejectedValueOnce(new Error("finalize failed"));
    mocks.trashItem.mockResolvedValueOnce(undefined);

    await expect(
      handleHostCommand("host_trash_paths", { paths: ["ok.md"] }, null),
    ).rejects.toThrow("finalize failed");
  });
});

describe("host_clipboard_read_image dispatch", () => {
  it("prefers image/png over less-preferred image/* flavours", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    mocks.clipboardRead.mockResolvedValueOnce([
      {
        types: ["image/tiff", "image/png"],
        getType: async (type: string) =>
          type === "image/png"
            ? new Blob([pngBytes], { type: "image/png" })
            : new Blob([new Uint8Array([1, 2])], { type }),
      },
    ]);

    await expect(
      handleHostCommand("host_clipboard_read_image", {}, null),
    ).resolves.toEqual({
      data: Buffer.from(pngBytes).toString("base64"),
      mime: "image/png",
    });
  });

  it("skips empty image blobs and returns null when none are valid", async () => {
    mocks.clipboardRead.mockResolvedValueOnce([
      {
        types: ["image/png"],
        getType: async () => new Blob([], { type: "image/png" }),
      },
    ]);

    await expect(
      handleHostCommand("host_clipboard_read_image", {}, null),
    ).resolves.toBeNull();
  });

  it("returns null when clipboard.read throws", async () => {
    mocks.clipboardRead.mockRejectedValueOnce(new Error("clipboard busy"));

    await expect(
      handleHostCommand("host_clipboard_read_image", {}, null),
    ).resolves.toBeNull();
  });
});
