import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flushAndClose: vi.fn(),
  flushAllDirty: vi.fn(),
  flushWorkingCopies: vi.fn(),
  flushWorkspaceSaveNow: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  hostCommands: { flush_and_close: mocks.flushAndClose },
}));
vi.mock("../../features/editor", () => ({
  editorControllerRegistry: { flushAllDirty: mocks.flushAllDirty },
}));
vi.mock("../services/workspacePersistence", () => ({
  flushWorkspaceSaveNow: mocks.flushWorkspaceSaveNow,
}));
vi.mock("@workspace/views", () => ({
  workingCopyRegistry: { flushAllDirty: mocks.flushWorkingCopies },
}));

import { flushBeforeQuit } from "./quitFlush";

describe("flushBeforeQuit", () => {
  beforeEach(() => {
    mocks.flushAndClose
      .mockReset()
      .mockResolvedValue({ ok: true, value: undefined });
    mocks.flushAllDirty.mockReset().mockResolvedValue(undefined);
    mocks.flushWorkingCopies.mockReset().mockResolvedValue(undefined);
    mocks.flushWorkspaceSaveNow
      .mockReset()
      .mockResolvedValue({ status: "durable", revision: 1 });
  });

  it("persists documents, then the workspace snapshot, then closes the window", async () => {
    await flushBeforeQuit();

    expect(mocks.flushAllDirty.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushWorkspaceSaveNow.mock.invocationCallOrder[0],
    );
    expect(mocks.flushWorkingCopies.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushWorkspaceSaveNow.mock.invocationCallOrder[0],
    );
    expect(mocks.flushWorkspaceSaveNow.mock.invocationCallOrder[0]).toBeLessThan(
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
    const reason = new Error("disk full");
    mocks.flushWorkspaceSaveNow.mockResolvedValueOnce({
      status: "failed",
      revision: 1,
      reason,
    });

    await flushBeforeQuit();

    expect(mocks.flushAndClose).not.toHaveBeenCalled();
  });

  it("awaits the workspace verdict before closing", async () => {
    let settle: (verdict: unknown) => void = () => {};
    mocks.flushWorkspaceSaveNow.mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );

    const quitting = flushBeforeQuit();
    await Promise.resolve();
    expect(mocks.flushAndClose).not.toHaveBeenCalled();

    settle({ status: "durable", revision: 2 });
    await quitting;
    expect(mocks.flushAndClose).toHaveBeenCalledWith();
  });
});
