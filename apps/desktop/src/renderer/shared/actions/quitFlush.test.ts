import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flushAndClose: vi.fn(),
  flushAllDirty: vi.fn(),
  flushWorkingCopies: vi.fn(),
  flushRuntime: vi.fn(),
  notifyStatus: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  hostCommands: { flush_and_close: mocks.flushAndClose },
}));
vi.mock("../../features/editor", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../features/editor")>();
  return {
    ...actual,
    getEditorControllerRegistry: () => ({
      flushAllDirty: mocks.flushAllDirty,
      notifyStatus: mocks.notifyStatus,
    }),
  };
});
vi.mock("@workspace/views", () => ({
  workingCopyRegistry: { flushAllDirty: mocks.flushWorkingCopies },
}));

import { flushBeforeQuit } from "./quitFlush";
import { setAppRuntime } from "./appRuntimeRef";
import { getTestWorkspace, resetTestWorkspace } from "../commands/testUtils";

describe("flushBeforeQuit", () => {
  beforeEach(() => {
    mocks.flushAndClose
      .mockReset()
      .mockResolvedValue({ ok: true, value: undefined });
    mocks.flushAllDirty.mockReset().mockResolvedValue([]);
    mocks.flushWorkingCopies.mockReset().mockResolvedValue([]);
    mocks.flushRuntime.mockReset().mockResolvedValue("clean");
    mocks.notifyStatus.mockReset();
    resetTestWorkspace();
    setAppRuntime({
      app: {
        workingCopies: { flushAllDirty: mocks.flushWorkingCopies },
      } as never,
      workspace: getTestWorkspace(),
      vaultPath: "/vault",
      flush: mocks.flushRuntime,
      dispose: () => {},
    });
  });

  it("persists documents, then the workspace snapshot, then closes the window", async () => {
    await flushBeforeQuit();

    expect(mocks.flushAllDirty.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushRuntime.mock.invocationCallOrder[0],
    );
    expect(mocks.flushWorkingCopies.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushRuntime.mock.invocationCallOrder[0],
    );
    expect(mocks.flushRuntime.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushAndClose.mock.invocationCallOrder[0],
    );
    expect(mocks.flushAndClose).toHaveBeenCalledWith();
    expect(mocks.notifyStatus).not.toHaveBeenCalled();
  });

  it("keeps the window open when a document flush throws", async () => {
    mocks.flushAllDirty.mockRejectedValueOnce(new Error("disk full"));

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
  });

  it("keeps the window open when editors report still-dirty paths", async () => {
    // A failed save does not throw (runCasSave swallows it and leaves the
    // document dirty); the registry verdict is the only failure signal.
    mocks.flushAllDirty.mockResolvedValueOnce(["notes/a.md"]);

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
    expect(mocks.notifyStatus).toHaveBeenCalledWith(
      expect.stringContaining("unsaved changes in notes/a.md"),
    );
  });

  it("keeps the window open when working copies report still-dirty paths", async () => {
    mocks.flushWorkingCopies.mockResolvedValueOnce(["canvas.canvas"]);

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
  });

  it("keeps the window open when the flush times out", async () => {
    vi.useFakeTimers();
    try {
      mocks.flushAllDirty.mockReturnValueOnce(new Promise(() => {}));
      mocks.flushWorkingCopies.mockResolvedValue([]);

      const quitting = flushBeforeQuit();
      await vi.advanceTimersByTimeAsync(1500);
      await quitting;

      expect(mocks.flushAndClose).not.toHaveBeenCalled();
      expect(mocks.notifyStatus).toHaveBeenCalledWith(
        expect.stringContaining("timed out"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the window open when the workspace verdict is failed", async () => {
    mocks.flushRuntime.mockResolvedValueOnce("failed");

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
  });

  it("awaits the workspace verdict before closing", async () => {
    let settle: (verdict: unknown) => void = () => {};
    mocks.flushRuntime.mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve as (verdict: unknown) => void;
      }),
    );

    const quitting = flushBeforeQuit();
    await Promise.resolve();
    expect(mocks.flushAndClose).not.toHaveBeenCalled();

    settle("clean");
    await quitting;
    expect(mocks.flushAndClose).toHaveBeenCalledWith();
  });
});
