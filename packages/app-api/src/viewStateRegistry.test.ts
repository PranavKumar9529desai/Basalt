import { describe, expect, it, vi } from "vitest";
import { ViewStateRegistry } from "./viewStateRegistry";

describe("ViewStateRegistry", () => {
  it("registers providers, harvests by id, and disposes cleanly", () => {
    const registry = new ViewStateRegistry();
    const mockProvider = {
      getViewState: () => ({ type: "markdown", scroll: { top: 120 } }),
    };

    const sub = registry.register("tab-1", mockProvider);
    expect(registry.size).toBe(1);
    expect(registry.harvest("tab-1")).toEqual({
      type: "markdown",
      scroll: { top: 120 },
    });

    sub.dispose();
    expect(registry.size).toBe(0);
    expect(registry.harvest("tab-1")).toBeUndefined();
  });

  it("harvestAll collects live states from all registered providers", () => {
    const registry = new ViewStateRegistry();
    registry.register("tab-editor", {
      getViewState: () => ({ type: "markdown", scroll: { top: 100 } }),
    });
    registry.register("tab-canvas", {
      getViewState: () => ({ type: "canvas", zoom: 1.5 }),
    });

    const all = registry.harvestAll();
    expect(all).toEqual({
      "tab-editor": { type: "markdown", scroll: { top: 100 } },
      "tab-canvas": { type: "canvas", zoom: 1.5 },
    });
  });

  it("harvestToPath stashes persistable file state, ignores synthetic paths, and drains once", () => {
    const registry = new ViewStateRegistry();
    registry.register("leaf-md", {
      getViewState: () => ({ type: "markdown", scroll: { top: 42 } }),
    });
    registry.register("leaf-graph", {
      getViewState: () => ({ type: "graph", local: true }),
    });

    expect(registry.harvestToPath("leaf-md", "notes/a.md")).toEqual({
      type: "markdown",
      scroll: { top: 42 },
    });
    expect(registry.harvestToPath("leaf-graph", "view://graph")).toBeUndefined();
    expect(registry.harvestToPath("leaf-graph", "folder://notes")).toBeUndefined();
    expect(registry.harvestToPath("missing", "notes/b.md")).toBeUndefined();
    expect(registry.pendingSize).toBe(1);
    expect(registry.getPendingFileState("notes/a.md")).toEqual({
      type: "markdown",
      scroll: { top: 42 },
    });

    expect(registry.drainPendingFileStates()).toEqual([
      { path: "notes/a.md", state: '{"type":"markdown","scroll":{"top":42}}' },
    ]);
    expect(registry.pendingSize).toBe(0);
    expect(registry.drainPendingFileStates()).toEqual([]);
  });

  it("isolates throwing providers during harvestToPath", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const registry = new ViewStateRegistry();
      registry.register("leaf-bad", {
        getViewState: () => {
          throw new Error("boom");
        },
      });
      expect(registry.harvestToPath("leaf-bad", "notes/bad.md")).toBeUndefined();
      expect(registry.pendingSize).toBe(0);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("rekeys pending file states across exact and folder renames", () => {
    const registry = new ViewStateRegistry();
    registry.recordFileState("notes/old.md", { type: "markdown", scroll: { top: 10 } });
    registry.recordFileState("folder/a.canvas", { type: "canvas", zoom: 1.25 });
    registry.recordFileState("other/keep.excalidraw.md", { type: "drawing", zoom: 0.8 });

    registry.rekey("notes/old.md", "notes/new.md");
    registry.rekey("folder", "archive");

    expect(registry.getPendingFileState("notes/old.md")).toBeUndefined();
    expect(registry.getPendingFileState("notes/new.md")).toEqual({
      type: "markdown",
      scroll: { top: 10 },
    });
    expect(registry.getPendingFileState("folder/a.canvas")).toBeUndefined();
    expect(registry.getPendingFileState("archive/a.canvas")).toEqual({
      type: "canvas",
      zoom: 1.25,
    });
    expect(registry.getPendingFileState("other/keep.excalidraw.md")).toEqual({
      type: "drawing",
      zoom: 0.8,
    });
  });

  it("clear drops both registered providers and pending file states", () => {
    const registry = new ViewStateRegistry();
    registry.register("leaf-1", {
      getViewState: () => ({ type: "markdown", scroll: { top: 5 } }),
    });
    registry.recordFileState("notes/a.md", { type: "markdown", scroll: { top: 15 } });

    registry.clear();

    expect(registry.size).toBe(0);
    expect(registry.pendingSize).toBe(0);
    expect(registry.harvest("leaf-1")).toBeUndefined();
    expect(registry.drainPendingFileStates()).toEqual([]);
  });

  it("does not drop a replacement provider when an older registration disposes", () => {
    const registry = new ViewStateRegistry();
    const first = registry.register("leaf-1", { getViewState: () => ({ v: 1 }) });
    const second = registry.register("leaf-1", { getViewState: () => ({ v: 2 }) });

    first.dispose();
    expect(registry.size).toBe(1);
    expect(registry.harvest("leaf-1")).toEqual({ v: 2 });

    second.dispose();
    expect(registry.size).toBe(0);
  });
});
