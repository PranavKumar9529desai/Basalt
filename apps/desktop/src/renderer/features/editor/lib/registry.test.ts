import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorControllerRegistry } from "./registry";
import type { EditorController } from "./controller";

const editorControllerRegistry = new EditorControllerRegistry();

function fakeController(): EditorController {
  // The registry only stores and hands back controllers — no behavior is
  // exercised through it — so a structurally-typed stub is sufficient.
  return {} as EditorController;
}

const PANES = ["pane-a", "pane-b", "pane-c"] as const;

describe("editorControllerRegistry", () => {
  afterEach(() => {
    for (const pane of PANES) editorControllerRegistry.unregister(pane);
  });

  it("stores and returns controllers per pane", () => {
    const a = fakeController();
    const b = fakeController();
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    expect(editorControllerRegistry.get("pane-a")).toBe(a);
    expect(editorControllerRegistry.get("pane-b")).toBe(b);
    expect(editorControllerRegistry.get("pane-c")).toBeUndefined();
  });

  it("keyed unregister removes only the matching pane's controller", () => {
    const a = fakeController();
    const b = fakeController();
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.unregister("pane-a");

    expect(editorControllerRegistry.get("pane-a")).toBeUndefined();
    expect(editorControllerRegistry.get("pane-b")).toBe(b);
  });

  it("re-registering a pane overwrites with the new controller", () => {
    const first = fakeController();
    const second = fakeController();
    editorControllerRegistry.register("pane-a", first);
    editorControllerRegistry.register("pane-a", second);

    expect(editorControllerRegistry.get("pane-a")).toBe(second);
  });

  it("notifies subscribers on register and unregister", () => {
    const listener = vi.fn();
    const unsubscribe = editorControllerRegistry.subscribe(listener);
    const controller = fakeController();

    editorControllerRegistry.register("pane-a", controller);
    expect(listener).toHaveBeenCalledTimes(1);

    editorControllerRegistry.unregister("pane-a");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    editorControllerRegistry.register("pane-a", controller);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("broadcastChanges forwards changes to sibling controllers excluding source", () => {
    const a = {
      applyRemoteChanges: vi.fn(),
    } as unknown as EditorController;
    const b = {
      applyRemoteChanges: vi.fn(),
    } as unknown as EditorController;
    const c = {
      applyRemoteChanges: vi.fn(),
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);
    editorControllerRegistry.register("pane-c", c);

    const dummyChanges = {} as never;
    editorControllerRegistry.broadcastChanges("test.md", dummyChanges, "pane-a");

    expect(a.applyRemoteChanges).not.toHaveBeenCalled();
    expect(b.applyRemoteChanges).toHaveBeenCalledWith("test.md", dummyChanges);
    expect(c.applyRemoteChanges).toHaveBeenCalledWith("test.md", dummyChanges);
  });

  it("broadcastChanges emits path-only buffer invalidation to siblings", () => {
    const a = {
      applyRemoteChanges: vi.fn(),
      invalidateBufferPath: vi.fn(),
    } as unknown as EditorController;
    const b = {
      applyRemoteChanges: vi.fn(),
      invalidateBufferPath: vi.fn(),
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    const dummyChanges = {} as never;
    editorControllerRegistry.broadcastChanges("test.md", dummyChanges, "pane-a");

    // The source pane already holds the edit; siblings get the path alone.
    expect(a.invalidateBufferPath).not.toHaveBeenCalled();
    expect(b.invalidateBufferPath).toHaveBeenCalledTimes(1);
    expect(b.invalidateBufferPath).toHaveBeenCalledWith("test.md");
  });

  it("getLatestDocText resolves live active view text or cached text", () => {
    const a = {
      getLoadedDocTextForPath: (p: string) =>
        p === "active.md" ? "live active text" : undefined,
    } as unknown as EditorController;
    const b = {
      getLoadedDocTextForPath: (p: string) =>
        p === "cached.md" ? "cached text" : undefined,
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    expect(editorControllerRegistry.getLatestDocText("active.md")).toBe(
      "live active text",
    );
    expect(
      editorControllerRegistry.getLatestDocText("active.md", "pane-a"),
    ).toBeUndefined();
    expect(editorControllerRegistry.getLatestDocText("cached.md")).toBe(
      "cached text",
    );
    expect(
      editorControllerRegistry.getLatestDocText("unknown.md"),
    ).toBeUndefined();
  });

  it("isPathDirty checks dirty status across registered controllers", () => {
    const a = {
      isPathDirty: (p: string) => p === "dirty.md",
    } as unknown as EditorController;
    const b = {
      isPathDirty: () => false,
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    expect(editorControllerRegistry.isPathDirty("dirty.md")).toBe(true);
    expect(editorControllerRegistry.isPathDirty("clean.md")).toBe(false);
  });

  it("single-flight save coordinator coalesces concurrent save requests", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const executeSave = vi.fn(() => promise);
    const a = {
      activeTab: () => ({ path: "note.md" }),
      executeSave,
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);

    const save1 = editorControllerRegistry.savePath("note.md");
    const save2 = editorControllerRegistry.savePath("note.md");

    // Only one save execution started
    expect(executeSave).toHaveBeenCalledTimes(1);

    resolve();
    await Promise.all([save1, save2]);
  });

  it("notifySaved and notifyDirty broadcast to controllers", () => {
    const a = {
      markPathSaved: vi.fn(),
      markPathDirty: vi.fn(),
      hasLease: () => true,
    } as unknown as EditorController;
    const b = {
      markPathSaved: vi.fn(),
      markPathDirty: vi.fn(),
      hasLease: () => true,
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.notifySaved("note.md");
    expect(a.markPathSaved).toHaveBeenCalledWith("note.md");
    expect(b.markPathSaved).toHaveBeenCalledWith("note.md");

    editorControllerRegistry.notifyDirty("note.md", "pane-a");
    expect(a.markPathDirty).not.toHaveBeenCalled();
    expect(b.markPathDirty).toHaveBeenCalledWith("note.md");
  });
  it("notifyStatus broadcasts a message to every controller's status line", () => {
    const a = { io: { setStatus: vi.fn() } } as unknown as EditorController;
    const b = { io: { setStatus: vi.fn() } } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.notifyStatus("Could not quit");
    expect(a.io.setStatus).toHaveBeenCalledWith("Could not quit");
    expect(b.io.setStatus).toHaveBeenCalledWith("Could not quit");

    editorControllerRegistry.notifyStatus(null);
    expect(a.io.setStatus).toHaveBeenCalledWith(null);
    expect(b.io.setStatus).toHaveBeenCalledWith(null);
  });

  it("flushPathIfDirty flushes when path is dirty in any controller", async () => {
    const executeSave = vi.fn().mockResolvedValue(undefined);
    const a = {
      isPathDirty: (p: string) => p === "dirty.md",
      activeTab: () => ({ path: "dirty.md" }),
      executeSave,
    } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);

    await editorControllerRegistry.flushPathIfDirty("clean.md");
    expect(executeSave).not.toHaveBeenCalled();

    await editorControllerRegistry.flushPathIfDirty("dirty.md");
    expect(executeSave).toHaveBeenCalled();
  });

  it("reloadPath notifies all controllers to reloadTabContent", () => {
    const a = { reloadTabContent: vi.fn() } as unknown as EditorController;
    const b = { reloadTabContent: vi.fn() } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.reloadPath("note.md");
    expect(a.reloadTabContent).toHaveBeenCalledWith("note.md");
    expect(b.reloadTabContent).toHaveBeenCalledWith("note.md");
  });
  it("rekeyPath moves a pending debounced save to the document's new path", async () => {
    vi.useFakeTimers();
    const executeSave = vi.fn().mockResolvedValue(undefined);
    const a = {
      activeTab: () => ({ path: "new.md" }),
      executeSave,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);

    editorControllerRegistry.scheduleSave("old.md", "pane-a");
    // The rename repointed the tab before the debounce elapsed.
    editorControllerRegistry.rekeyPath("old.md", "new.md");

    await vi.advanceTimersByTimeAsync(2100);
    expect(executeSave).toHaveBeenCalledWith("new.md");
    vi.useRealTimers();
  });
  it("a save re-keyed mid-flight does not wedge later saves of the new path", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    let currentPath = "old.md";
    const executeSave = vi.fn((path: string) =>
      path === "old.md" ? promise : Promise.resolve(),
    );
    const a = {
      activeTab: () => ({ path: currentPath }),
      getDocRevision: () => 0,
      executeSave,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);

    const first = editorControllerRegistry.savePath("old.md", "pane-a");
    currentPath = "new.md";
    editorControllerRegistry.rekeyPath("old.md", "new.md");
    resolve();
    await first;

    await editorControllerRegistry.savePath("new.md", "pane-a");
    expect(executeSave).toHaveBeenCalledWith("new.md");
  });

  it("a failed save does not retry in a loop (retry needs NEW edits)", async () => {
    const executeSave = vi.fn().mockResolvedValue(undefined);
    const a = {
      activeTab: () => ({ path: "note.md" }),
      // Document still dirty after the attempt, but no new edits arrived.
      getDocRevision: () => 7,
      isPathDirty: () => true,
      executeSave,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);

    await editorControllerRegistry.savePath("note.md", "pane-a");
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(executeSave).toHaveBeenCalledTimes(1);
  });
  it("flushAllDirty writes every dirty document across panes (quit guard)", async () => {
    const saveA = vi.fn().mockResolvedValue(undefined);
    const saveB = vi.fn().mockResolvedValue(undefined);
    const a = {
      activeTab: () => ({ path: "a.md" }),
      getDirtyDocPaths: () => ["a.md"],
      executeSave: saveA,
    } as unknown as EditorController;
    const b = {
      activeTab: () => ({ path: "b.md" }),
      getDirtyDocPaths: () => ["b.md"],
      executeSave: saveB,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    await editorControllerRegistry.flushAllDirty();

    expect(saveA).toHaveBeenCalledWith("a.md");
    expect(saveB).toHaveBeenCalledWith("b.md");
  });
  it("flushAllDirty reports rejected saves and still flushes the rest", async () => {
    const saveOk = vi.fn().mockResolvedValue(undefined);
    const a = {
      activeTab: () => ({ path: "bad.md" }),
      getDirtyDocPaths: () => ["bad.md"],
      executeSave: vi.fn().mockRejectedValue(new Error("disk full")),
    } as unknown as EditorController;
    const b = {
      activeTab: () => ({ path: "good.md" }),
      getDirtyDocPaths: () => ["good.md"],
      executeSave: saveOk,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    const failed = await editorControllerRegistry.flushAllDirty();

    expect(saveOk).toHaveBeenCalledWith("good.md");
    expect(failed).toContain("bad.md");
    // good.md's stub keeps reporting itself dirty, so it is a
    // still-dirty verdict too — the quit guard blocks either way.
    expect(failed).toContain("good.md");
  });

  it("reports documents still dirty after flush so quit can stay open", async () => {
    const saveA = vi.fn().mockResolvedValue(undefined);
    const a = {
      activeTab: () => ({ path: "a.md" }),
      getDirtyDocPaths: () => ["a.md"],
      executeSave: saveA,
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-c", a);

    const failed = await editorControllerRegistry.flushAllDirty();

    expect(failed).toContain("a.md");
  });
  it("edits made after a mid-flight rename are still saved (alias resolution)", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const saved: string[] = [];
    let revision = 3;
    const a = {
      activeTab: () => ({ path: "new.md" }),
      hasDocForPath: () => true,
      getDocRevision: (p: string) => (p === "new.md" ? revision : revision),
      resolveDocKey: (p: string) => (p === "old.md" ? "new.md" : p),
      isPathDirty: (p: string) => p === "new.md",
      executeSave: vi.fn((p: string) => {
        saved.push(p);
        return p === "old.md" ? promise : Promise.resolve();
      }),
    } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);

    const first = editorControllerRegistry.savePath("old.md", "pane-a");
    // Rename lands mid-write, then the user keeps typing: the retry must target
    // the document's CURRENT key, or those edits are stranded.
    editorControllerRegistry.rekeyPath("old.md", "new.md");
    revision = 4;
    resolve();
    await first;
    await new Promise((r) => setTimeout(r, 5));

    expect(saved).toEqual(["old.md", "new.md"]);
  });
});
