import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { isPackaged: false, getVersion: () => "0.11.0" },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openExternal: vi.fn() },
}));
vi.mock("./lifecycle", () => ({
  requestFlushBeforeInstall: vi.fn(async () => true),
}));

import {
  AppUpdater,
  INITIAL_CHECK_DELAY_MS,
  PERIODIC_CHECK_INTERVAL_MS,
  createElectronUpdaterDriver,
  type UpdateInfo,
  type UpdaterDriver,
} from "./updater";

interface FakeDriver extends UpdaterDriver {
  checkForUpdates: ReturnType<typeof vi.fn<() => Promise<UpdateInfo | null>>>;
  downloadUpdate: ReturnType<
    typeof vi.fn<(onProgress: (percent: number) => void) => Promise<void>>
  >;
  quitAndInstall: ReturnType<typeof vi.fn<() => void>>;
}

function createFakeDriver(overrides: Partial<UpdaterDriver> = {}): FakeDriver {
  return {
    supported: true,
    canAutoInstall: true,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdates: vi.fn(async (): Promise<UpdateInfo | null> => null),
    downloadUpdate: vi.fn(async () => {}),
    quitAndInstall: vi.fn(),
    ...overrides,
  } as FakeDriver;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const availableInfo: UpdateInfo = {
  version: "0.12.0",
  releaseDate: "2026-12-01T00:00:00.000Z",
  releaseNotes: "- Faster startup\n- Fixed updates",
  releaseUrl: "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v0.12.0",
};

function createUpdater(
  driver: FakeDriver,
  overrides: Partial<{
    openUrl: (url: string) => void | Promise<void>;
    flushBeforeInstall: () => Promise<boolean>;
    emit: (snapshot: unknown) => void;
    initialAutoCheckUpdates: boolean;
  }> = {},
) {
  return new AppUpdater({
    driver,
    currentVersion: "0.11.0",
    openUrl: overrides.openUrl ?? vi.fn(),
    flushBeforeInstall: overrides.flushBeforeInstall ?? vi.fn(async () => true),
    emit: overrides.emit ?? vi.fn(),
    initialAutoCheckUpdates: overrides.initialAutoCheckUpdates,
  });
}

describe("AppUpdater", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("configures the driver with auto-download and auto-install-on-quit disabled", () => {
    const driver = createFakeDriver();
    const updater = createUpdater(driver);

    expect(driver.autoDownload).toBe(false);
    expect(driver.autoInstallOnAppQuit).toBe(false);
    expect(updater.getState()).toEqual({
      status: "idle",
      currentVersion: "0.11.0",
      availableVersion: null,
      releaseDate: null,
      releaseNotes: null,
      releaseUrl: null,
      progress: null,
      error: null,
      autoCheckUpdates: true,
      canAutoInstall: true,
      supported: true,
    });
    expect(Object.isFrozen(updater.getState())).toBe(true);
    updater.dispose();
  });

  it("walks idle -> checking -> available -> downloading -> downloaded -> install", async () => {
    const snapshots: unknown[] = [];
    const operations: string[] = [];
    const driver = createFakeDriver();
    driver.checkForUpdates.mockResolvedValue(availableInfo);
    driver.downloadUpdate.mockImplementation(async (onProgress) => {
      onProgress(40);
      onProgress(100);
      operations.push("download");
    });
    driver.quitAndInstall.mockImplementation(() => {
      operations.push("quitAndInstall");
    });
    const openUrl = vi.fn();
    const flushBeforeInstall = vi.fn(async () => {
      operations.push("flush");
      return true;
    });
    const updater = createUpdater(driver, {
      emit: (snapshot) => snapshots.push(snapshot),
      openUrl,
      flushBeforeInstall,
    });

    const checking = deferred<UpdateInfo | null>();
    driver.checkForUpdates.mockReturnValueOnce(checking.promise);
    const checkPromise = updater.checkForUpdates({ manual: true });
    expect(updater.getState().status).toBe("checking");
    checking.resolve(availableInfo);
    const available = await checkPromise;

    expect(available).toMatchObject({
      status: "available",
      availableVersion: "0.12.0",
      releaseDate: availableInfo.releaseDate,
      releaseNotes: availableInfo.releaseNotes,
      releaseUrl: availableInfo.releaseUrl,
      progress: null,
      error: null,
    });
    expect(
      snapshots.map((snapshot) => (snapshot as { status: string }).status),
    ).toEqual(["checking", "available"]);

    const downloaded = await updater.downloadUpdate();
    expect(downloaded).toMatchObject({
      status: "downloaded",
      progress: 100,
      error: null,
    });
    expect(
      snapshots.map((snapshot) => (snapshot as { status: string }).status),
    ).toEqual([
      "checking",
      "available",
      "downloading",
      "downloading",
      "downloading",
      "downloaded",
    ]);

    const installed = await updater.installUpdate();
    expect(installed.status).toBe("downloaded");
    expect(flushBeforeInstall).toHaveBeenCalledOnce();
    expect(openUrl).not.toHaveBeenCalled();
    expect(operations).toEqual(["download", "flush", "quitAndInstall"]);
    updater.dispose();
  });

  it("defers the initial background check by 10s, repeats every 12h, and stops when disposed", async () => {
    const driver = createFakeDriver();
    const updater = createUpdater(driver);

    expect(driver.checkForUpdates).not.toHaveBeenCalled();
    updater.start();
    updater.start();

    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS - 1);
    expect(driver.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS - 1);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);

    updater.dispose();
    await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS * 2);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it("disables and re-enables scheduled checks with autoCheckUpdates", async () => {
    const driver = createFakeDriver();
    const updater = createUpdater(driver);
    updater.start();

    expect(updater.setAutoCheck(false).autoCheckUpdates).toBe(false);
    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS * 2);
    expect(driver.checkForUpdates).not.toHaveBeenCalled();

    expect(updater.setAutoCheck(true).autoCheckUpdates).toBe(true);
    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);
    updater.dispose();
  });

  it("does not schedule checks when autoCheckUpdates starts disabled", async () => {
    const driver = createFakeDriver();
    const updater = createUpdater(driver, { initialAutoCheckUpdates: false });
    updater.start();

    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS * 2);
    expect(driver.checkForUpdates).not.toHaveBeenCalled();
    updater.dispose();
  });

  it("swallows background network/offline errors silently and returns to idle", async () => {
    const driver = createFakeDriver();
    driver.checkForUpdates.mockRejectedValueOnce(
      Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), {
        code: "ENOTFOUND",
      }),
    );
    const updater = createUpdater(driver);
    updater.start();

    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS);
    const state = updater.getState();
    expect(state.status).toBe("idle");
    expect(state.error).toBeNull();
    expect(state.availableVersion).toBeNull();
    updater.dispose();
  });

  it("stays idle with no available version when the driver returns the current version", async () => {
    const driver = createFakeDriver();
    driver.checkForUpdates.mockResolvedValue({
      ...availableInfo,
      version: "0.11.0",
    });
    const updater = createUpdater(driver);

    const state = await updater.checkForUpdates({ manual: true });
    expect(state).toMatchObject({
      status: "idle",
      availableVersion: null,
      releaseNotes: null,
      releaseUrl: null,
      error: null,
    });
    updater.dispose();
  });

  it("surfaces a human-readable error on manual check failures", async () => {
    const driver = createFakeDriver();
    driver.checkForUpdates.mockRejectedValueOnce(
      Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), {
        code: "ENOTFOUND",
      }),
    );
    const updater = createUpdater(driver);

    const state = await updater.checkForUpdates({ manual: true });
    expect(state.status).toBe("error");
    expect(state.error).toMatch(/offline|internet|connection/i);
    expect(Object.isFrozen(state)).toBe(true);
    updater.dispose();
  });

  it("surfaces download failures and allows a retry", async () => {
    const driver = createFakeDriver();
    driver.checkForUpdates.mockResolvedValue(availableInfo);
    driver.downloadUpdate.mockRejectedValueOnce(new Error("connection reset"));
    const updater = createUpdater(driver);

    await updater.checkForUpdates({ manual: true });
    const failed = await updater.downloadUpdate();
    expect(failed).toMatchObject({
      status: "error",
      availableVersion: "0.12.0",
      error: "connection reset",
      progress: null,
    });

    driver.downloadUpdate.mockImplementationOnce(async (onProgress) => {
      onProgress(100);
    });
    const retried = await updater.downloadUpdate();
    expect(retried).toMatchObject({
      status: "downloaded",
      progress: 100,
      error: null,
    });
    updater.dispose();
  });

  it("routes install to the release URL on unsigned macOS builds", async () => {
    const driver = createFakeDriver({ canAutoInstall: false });
    driver.checkForUpdates.mockResolvedValue(availableInfo);
    const openUrl = vi.fn();
    const flushBeforeInstall = vi.fn(async () => true);
    const updater = createUpdater(driver, { openUrl, flushBeforeInstall });

    await updater.checkForUpdates({ manual: true });
    const state = await updater.installUpdate();

    expect(openUrl).toHaveBeenCalledWith(availableInfo.releaseUrl);
    expect(flushBeforeInstall).not.toHaveBeenCalled();
    expect(driver.quitAndInstall).not.toHaveBeenCalled();
    expect(state.canAutoInstall).toBe(false);
    expect(state.status).toBe("available");
    updater.dispose();
  });

  it("aborts install safely when the flush barrier fails or rejects", async () => {
    for (const flush of [
      vi.fn(async () => false),
      vi.fn(async () => {
        throw new Error("save failed");
      }),
    ]) {
      const driver = createFakeDriver();
      driver.checkForUpdates.mockResolvedValue(availableInfo);
      driver.downloadUpdate.mockResolvedValue(undefined);
      const updater = createUpdater(driver, {
        flushBeforeInstall: flush as unknown as () => Promise<boolean>,
      });
      await updater.checkForUpdates({ manual: true });
      await updater.downloadUpdate();

      const state = await updater.installUpdate();
      expect(flush).toHaveBeenCalledOnce();
      expect(driver.quitAndInstall).not.toHaveBeenCalled();
      expect(state.status).toBe("downloaded");
      expect(state.error).toBeTruthy();
      updater.dispose();
    }
  });

  it("stays inert and throws nothing when the driver is unsupported", async () => {
    const driver = createFakeDriver({
      supported: false,
      canAutoInstall: false,
    });
    const openUrl = vi.fn();
    const flushBeforeInstall = vi.fn(async () => true);
    const updater = createUpdater(driver, { openUrl, flushBeforeInstall });
    updater.start();

    await vi.advanceTimersByTimeAsync(INITIAL_CHECK_DELAY_MS * 2);
    expect(driver.checkForUpdates).not.toHaveBeenCalled();

    const checked = await updater.checkForUpdates({ manual: true });
    expect(checked).toMatchObject({
      status: "idle",
      supported: false,
      error: null,
    });
    await updater.downloadUpdate();
    await updater.installUpdate();
    expect(driver.downloadUpdate).not.toHaveBeenCalled();
    expect(driver.quitAndInstall).not.toHaveBeenCalled();
    expect(openUrl).not.toHaveBeenCalled();
    expect(flushBeforeInstall).not.toHaveBeenCalled();
    updater.dispose();
  });

  it("ignores background checks while downloading or downloaded", async () => {
    const driver = createFakeDriver();
    driver.checkForUpdates.mockResolvedValue(availableInfo);
    driver.downloadUpdate.mockImplementation(async (onProgress) => {
      onProgress(50);
    });
    const updater = createUpdater(driver);
    updater.start();

    await updater.checkForUpdates({ manual: true });
    await updater.downloadUpdate();
    driver.checkForUpdates.mockClear();

    await updater.checkForUpdates({ manual: false });
    await updater.checkForUpdates({ manual: true });
    expect(driver.checkForUpdates).not.toHaveBeenCalled();
    updater.dispose();
  });
});

function createFakeAutoUpdater(
  checkForUpdates: () => Promise<{
    isUpdateAvailable?: boolean;
    updateInfo?: {
      version: string;
      releaseDate?: string | null;
      releaseNotes?: string | null;
    };
  } | null> = async () => null,
) {
  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn(checkForUpdates),
    downloadUpdate: vi.fn(async () => {}),
    quitAndInstall: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  };
}

describe("createElectronUpdaterDriver", () => {
  it("reports unsupported cleanly when the app is unpackaged", async () => {
    const driver = createElectronUpdaterDriver({ packaged: false });
    expect(driver.supported).toBe(false);
    expect(driver.canAutoInstall).toBe(false);
    await expect(driver.checkForUpdates()).resolves.toBeNull();
    await expect(driver.downloadUpdate(() => {})).resolves.toBeUndefined();
    expect(() => driver.quitAndInstall()).not.toThrow();
  });

  it("returns null when electron-updater reports no available update even with updateInfo", async () => {
    const updater = createFakeAutoUpdater(async () => ({
      isUpdateAvailable: false,
      updateInfo: { version: "0.12.0" },
    }));
    const driver = createElectronUpdaterDriver({
      packaged: true,
      platform: "linux",
      currentVersion: "0.11.0",
      loadAutoUpdater: async () => updater,
    });

    await expect(driver.checkForUpdates()).resolves.toBeNull();
  });

  it("suppresses missing-version and same-version updateInfo payloads", async () => {
    for (const updateInfo of [
      undefined,
      { version: "" },
      { version: "0.11.0" },
    ]) {
      const updater = createFakeAutoUpdater(async () => ({
        isUpdateAvailable: true,
        ...(updateInfo ? { updateInfo } : {}),
      }));
      const driver = createElectronUpdaterDriver({
        packaged: true,
        platform: "linux",
        currentVersion: "0.11.0",
        loadAutoUpdater: async () => updater,
      });

      await expect(driver.checkForUpdates()).resolves.toBeNull();
    }
  });

  it("normalizes a genuinely newer update", async () => {
    const updater = createFakeAutoUpdater(async () => ({
      isUpdateAvailable: true,
      updateInfo: {
        version: "0.12.0",
        releaseDate: "2026-12-01T00:00:00.000Z",
        releaseNotes: "- Faster startup",
      },
    }));
    const driver = createElectronUpdaterDriver({
      packaged: true,
      platform: "linux",
      currentVersion: "0.11.0",
      loadAutoUpdater: async () => updater,
    });

    await expect(driver.checkForUpdates()).resolves.toEqual({
      version: "0.12.0",
      releaseDate: "2026-12-01T00:00:00.000Z",
      releaseNotes: "- Faster startup",
      releaseUrl:
        "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v0.12.0",
    });
  });

  it("clears a rejected lazy load so a later check can retry", async () => {
    const updater = createFakeAutoUpdater(async () => ({
      isUpdateAvailable: true,
      updateInfo: { version: "0.12.0" },
    }));
    const loadAutoUpdater = vi
      .fn<() => Promise<typeof updater>>()
      .mockRejectedValueOnce(new Error("transient load failure"))
      .mockResolvedValueOnce(updater);
    const driver = createElectronUpdaterDriver({
      packaged: true,
      platform: "linux",
      currentVersion: "0.11.0",
      loadAutoUpdater,
    });

    await expect(driver.checkForUpdates()).rejects.toThrow(
      "transient load failure",
    );
    await expect(driver.checkForUpdates()).resolves.toMatchObject({
      version: "0.12.0",
    });
    expect(loadAutoUpdater).toHaveBeenCalledTimes(2);
  });
});
