import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  WorkingCopy,
  WorkingCopyRegistry,
} from "../registry/workingCopyRegistry";

describe("WorkingCopyRegistry", () => {
  let registry: WorkingCopyRegistry;

  beforeEach(() => {
    registry = new WorkingCopyRegistry();
  });

  it("registers and unregisters a working copy via IDisposable", () => {
    const copy: WorkingCopy = {
      id: "tab-1",
      path: "notes/canvas.canvas",
      isDirty: () => false,
      flush: vi.fn().mockResolvedValue(undefined),
    };

    const sub = registry.register(copy);
    expect(registry.size).toBe(1);

    sub.dispose();
    expect(registry.size).toBe(0);
  });

  it("checks dirty status globally and by path", () => {
    const cleanCopy: WorkingCopy = {
      id: "tab-1",
      path: "notes/clean.canvas",
      isDirty: () => false,
      flush: vi.fn().mockResolvedValue(undefined),
    };

    const dirtyCopy: WorkingCopy = {
      id: "tab-2",
      path: "notes/dirty.kanban",
      isDirty: () => true,
      flush: vi.fn().mockResolvedValue(undefined),
    };

    registry.register(cleanCopy);
    registry.register(dirtyCopy);

    expect(registry.isDirty()).toBe(true);
    expect(registry.isDirty("notes/clean.canvas")).toBe(false);
    expect(registry.isDirty("notes/dirty.kanban")).toBe(true);
  });

  it("flushes all dirty working copies concurrently", async () => {
    const flush1 = vi.fn().mockResolvedValue(undefined);
    const flush2 = vi.fn().mockResolvedValue(undefined);
    const cleanFlush = vi.fn().mockResolvedValue(undefined);

    registry.register({
      id: "tab-1",
      path: "card.canvas",
      isDirty: () => true,
      flush: flush1,
    });
    registry.register({
      id: "tab-2",
      path: "board.kanban",
      isDirty: () => true,
      flush: flush2,
    });
    registry.register({
      id: "tab-3",
      path: "clean.drawing",
      isDirty: () => false,
      flush: cleanFlush,
    });

    await registry.flushAllDirty();

    expect(flush1).toHaveBeenCalledTimes(1);
    expect(flush2).toHaveBeenCalledTimes(1);
    expect(cleanFlush).not.toHaveBeenCalled();
  });

  it("isolates errors during flushAllDirty so remaining copies flush", async () => {
    const failingFlush = vi
      .fn()
      .mockRejectedValue(new Error("Disk write failed"));
    const successfulFlush = vi.fn().mockResolvedValue(undefined);

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    registry.register({
      id: "tab-1",
      path: "fail.canvas",
      isDirty: () => true,
      flush: failingFlush,
    });
    registry.register({
      id: "tab-2",
      path: "success.kanban",
      isDirty: () => true,
      flush: successfulFlush,
    });

    await registry.flushAllDirty();

    expect(failingFlush).toHaveBeenCalledTimes(1);
    expect(successfulFlush).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });
});
