import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flushAndClose: vi.fn(),
  flushAllDirty: vi.fn(),
  flushWorkingCopies: vi.fn(),
  flushRuntime: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  hostCommands: { flush_and_close: mocks.flushAndClose },
}));
vi.mock("../../features/editor", () => ({
  editorControllerRegistry: { flushAllDirty: mocks.flushAllDirty },
}));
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
    mocks.flushAllDirty.mockReset().mockResolvedValue(undefined);
    mocks.flushWorkingCopies.mockReset().mockResolvedValue(undefined);
    mocks.flushRuntime.mockReset().mockResolvedValue("clean");
    resetTestWorkspace();
    setAppRuntime({
      app: undefined as never,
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
  });

  it("keeps the window open when a document flush throws", async () => {
    mocks.flushAllDirty.mockRejectedValueOnce(new Error("disk full"));

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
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
