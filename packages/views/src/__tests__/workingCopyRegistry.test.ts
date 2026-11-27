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
    let successDirty = true;
    const successfulFlush = vi.fn().mockImplementation(async () => {
      successDirty = false;
    });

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
      isDirty: () => successDirty,
      flush: successfulFlush,
    });

    const failed = await registry.flushAllDirty();

    expect(failingFlush).toHaveBeenCalledTimes(1);
    expect(successfulFlush).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();
    expect(failed).toEqual(["fail.canvas"]);

    consoleError.mockRestore();
  });

  it("discard clears dirty state through the working copy seam", async () => {
    let dirty = true;
    const discard = vi.fn(() => {
      dirty = false;
    });
    const flush = vi.fn().mockResolvedValue(undefined);
    registry.register({
      id: "tab-1",
      path: "tmp/fixture.canvas",
      isDirty: () => dirty,
      flush,
      discard,
    });

    expect(registry.discard("tab-1")).toBe(true);
    expect(discard).toHaveBeenCalledOnce();
    expect(registry.isDirty()).toBe(false);
    expect(registry.discard("missing")).toBe(false);

    await registry.flushAllDirty();
    expect(flush).not.toHaveBeenCalled();
  });

  it("discardPath addresses every copy on a deleted fixture path", () => {
    const firstDiscard = vi.fn();
    const secondDiscard = vi.fn();
    const untouched = vi.fn();
    registry.register({
      id: "tab-1",
      path: "tmp/fixture.canvas",
      isDirty: () => true,
      flush: vi.fn().mockResolvedValue(undefined),
      discard: firstDiscard,
    });
    registry.register({
      id: "tab-2",
      path: "tmp/fixture.canvas",
      isDirty: () => true,
      flush: vi.fn().mockResolvedValue(undefined),
      discard: secondDiscard,
    });
    registry.register({
      id: "tab-3",
      path: "notes/real.md",
      isDirty: () => true,
      flush: vi.fn().mockResolvedValue(undefined),
      discard: untouched,
    });

    expect(registry.discardPath("tmp/fixture.canvas")).toBe(2);
    expect(firstDiscard).toHaveBeenCalledOnce();
    expect(secondDiscard).toHaveBeenCalledOnce();
    expect(untouched).not.toHaveBeenCalled();
  });
});
