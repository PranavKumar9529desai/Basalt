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

  it("reloadPath notifies all controllers to reloadTabContent", () => {
    const a = { reloadTabContent: vi.fn() } as unknown as EditorController;
    const b = { reloadTabContent: vi.fn() } as unknown as EditorController;

    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.reloadPath("note.md");
    expect(a.reloadTabContent).toHaveBeenCalledWith("note.md");
    expect(b.reloadTabContent).toHaveBeenCalledWith("note.md");
  });

  it("rekeyPaths dispatches renameDoc to every registered controller", () => {
    const a = { renameDoc: vi.fn() } as unknown as EditorController;
    const b = { renameDoc: vi.fn() } as unknown as EditorController;
    editorControllerRegistry.register("pane-a", a);
    editorControllerRegistry.register("pane-b", b);

    editorControllerRegistry.rekeyPaths([{ from: "old.md", to: "new.md" }]);
    expect(a.renameDoc).toHaveBeenCalledWith("old.md", "new.md");
    expect(b.renameDoc).toHaveBeenCalledWith("old.md", "new.md");
  });
});
