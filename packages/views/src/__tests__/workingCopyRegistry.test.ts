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
    };

    const dirtyCopy: WorkingCopy = {
      id: "tab-2",
      path: "notes/dirty.kanban",
      isDirty: () => true,
    };

    registry.register(cleanCopy);
    registry.register(dirtyCopy);

    expect(registry.isDirty()).toBe(true);
    expect(registry.isDirty("notes/clean.canvas")).toBe(false);
    expect(registry.isDirty("notes/dirty.kanban")).toBe(true);
  });

  it("discard clears dirty state through the working copy seam", () => {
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
  });

  it("discardPath addresses every copy on a deleted fixture path", () => {
    const firstDiscard = vi.fn();
    const secondDiscard = vi.fn();
    const untouched = vi.fn();
    registry.register({
      id: "tab-1",
      path: "tmp/fixture.canvas",
      isDirty: () => true,
      discard: firstDiscard,
    });
    registry.register({
      id: "tab-2",
      path: "tmp/fixture.canvas",
      isDirty: () => true,
      discard: secondDiscard,
    });
    registry.register({
      id: "tab-3",
      path: "notes/real.md",
      isDirty: () => true,
      discard: untouched,
    });

    expect(registry.discardPath("tmp/fixture.canvas")).toBe(2);
    expect(firstDiscard).toHaveBeenCalledOnce();
    expect(secondDiscard).toHaveBeenCalledOnce();
    expect(untouched).not.toHaveBeenCalled();
  });
});
