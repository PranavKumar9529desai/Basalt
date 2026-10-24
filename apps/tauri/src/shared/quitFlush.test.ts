import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  flushAllDirty: vi.fn().mockResolvedValue(undefined),
  flushWorkspaceSaveNow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("../features/editor", () => ({
  editorControllerRegistry: { flushAllDirty: mocks.flushAllDirty },
}));
vi.mock("./workspacePersistence", () => ({
  flushWorkspaceSaveNow: mocks.flushWorkspaceSaveNow,
}));

import { flushBeforeQuit } from "./quitFlush";

describe("flushBeforeQuit", () => {
  it("persists documents, then the workspace snapshot, then closes the window", async () => {
    mocks.invoke.mockClear();
    mocks.flushAllDirty.mockClear();
    mocks.flushWorkspaceSaveNow.mockClear();

    await flushBeforeQuit();

    // Documents before layout: losing a note is worse than losing a tab list.
    expect(mocks.flushAllDirty.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.flushWorkspaceSaveNow.mock.invocationCallOrder[0],
    );
    expect(mocks.flushWorkspaceSaveNow.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.invoke.mock.invocationCallOrder[0],
    );
    expect(mocks.invoke).toHaveBeenCalledWith("flush_and_close");
  });

  it("still closes the window when a flush throws", async () => {
    mocks.invoke.mockClear();
    mocks.flushAllDirty.mockRejectedValueOnce(new Error("disk full"));

    await flushBeforeQuit();

    expect(mocks.invoke).toHaveBeenCalledWith("flush_and_close");
  });
});
