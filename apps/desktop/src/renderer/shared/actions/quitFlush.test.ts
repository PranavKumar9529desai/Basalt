import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flushAndClose: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
  flushAllDirty: vi.fn().mockResolvedValue(undefined),
  flushWorkingCopies: vi.fn().mockResolvedValue(undefined),
  flushWorkspaceSaveNow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  hostCommands: { flush_and_close: mocks.flushAndClose },
}));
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
  it("persists documents, then the workspace snapshot, then closes the window", async () => {
    mocks.flushAndClose.mockClear();
    mocks.flushAllDirty.mockClear();
    mocks.flushWorkingCopies.mockClear();
    mocks.flushWorkspaceSaveNow.mockClear();

    await flushBeforeQuit();

    // Both Markdown notes and working copies (Canvas, Kanban, Drawing) flush before layout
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

  it("still closes the window when a flush throws", async () => {
    mocks.flushAndClose.mockClear();
    mocks.flushAllDirty.mockRejectedValueOnce(new Error("disk full"));

    await flushBeforeQuit();

    expect(mocks.flushAndClose).toHaveBeenCalledWith();
  });
});
