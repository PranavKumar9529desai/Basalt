import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  flushAllDirty: vi.fn(),
  flushWorkingCopies: vi.fn(),
  flushWorkspaceSaveNow: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({ invoke: mocks.invoke }));
vi.mock("../../features/editor", () => ({
  editorControllerRegistry: { flushAllDirty: mocks.flushAllDirty },
}));
vi.mock("../hooks/workspacePersistence", () => ({
  flushWorkspaceSaveNow: mocks.flushWorkspaceSaveNow,
}));
vi.mock("@workspace/views", () => ({
  workingCopyRegistry: { flushAllDirty: mocks.flushWorkingCopies },
}));

import { flushBeforeQuit } from "./quitFlush";

describe("flushBeforeQuit", () => {
  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue(undefined);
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
      mocks.invoke.mock.invocationCallOrder[0],
    );
    expect(mocks.invoke).toHaveBeenCalledWith("flush_and_close");
  });

  it("still closes the window when a document flush throws", async () => {
    mocks.flushAllDirty.mockRejectedValueOnce(new Error("disk full"));

    await flushBeforeQuit();

    expect(mocks.invoke).toHaveBeenCalledWith("flush_and_close");
  });

  it("keeps the window open when the workspace verdict is failed", async () => {
    const reason = new Error("disk full");
    mocks.flushWorkspaceSaveNow.mockResolvedValueOnce({
      status: "failed",
      revision: 1,
      reason,
    });

    await flushBeforeQuit();

    expect(mocks.invoke).not.toHaveBeenCalled();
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
    expect(mocks.invoke).not.toHaveBeenCalled();

    settle({ status: "durable", revision: 2 });
    await quitting;
    expect(mocks.invoke).toHaveBeenCalledWith("flush_and_close");
  });
});
