import { afterEach, describe, expect, it, vi } from "vitest";

import {
  activateEditorRuntime,
  createComposerOverlayStore,
  createPasteAsPickerStore,
  editorRuntimeDescriptor,
  installComposerOverlayStore,
  installPasteAsPickerStore,
  type EditorRuntimeActivation,
  type EditorRuntimeController,
} from "./runtime";
import {
  getPendingPasteAs,
  showPasteAsPicker,
} from "./lib/pasteAsPicker";
import {
  getComposerStep,
  showComposerStep,
} from "./lib/composerOverlay";
import type { EditorController } from "./lib/controller";

function fakeController(
  entries: unknown[],
  options: { text?: string } = {},
): EditorController {
  let dirtyDocs = ["dirty.md"];
  return {
    activeTab: () => ({ path: "note.md" }),
    getView: () => ({ hasFocus: true }),
    applyRemoteChanges: (path: string, changes: unknown) =>
      entries.push(["remote", path, changes]),
    invalidateBufferPath: (path: string) => entries.push(["invalidate", path]),
    reloadTabContent: (path: string) => entries.push(["reload", path]),
    getLoadedDocTextForPath: (path: string) =>
      path === "note.md" ? (options.text ?? "latest text") : undefined,
    hasDocForPath: (path: string) =>
      path === "note.md" || dirtyDocs.includes(path),
    isPathDirty: (path: string) =>
      path === "dirty.md" && dirtyDocs.includes(path),
    hasLease: () => true,
    markPathSaved: (path: string) => entries.push(["saved", path]),
    markPathDirty: (path: string) => entries.push(["dirty", path]),
    io: { setStatus: (message: string | null) => entries.push(["status", message]) },
    renameDoc: (from: string, to: string) =>
      entries.push(["rename", from, to]),
    executeSave: async (path: string) => {
      entries.push(["save", path]);
      if (path === "dirty.md") dirtyDocs = [];
    },
    getDirtyDocPaths: () => dirtyDocs,
  } as unknown as EditorController;
}

describe("editor runtime activation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes descriptor metadata and a live empty controller", () => {
    expect(editorRuntimeDescriptor.id).toBe("editor");
    expect(editorRuntimeDescriptor.name).toBe("editor");
    expect(editorRuntimeDescriptor.activate).toBe(activateEditorRuntime);

    const runtime = activateEditorRuntime();
    expect(runtime.id).toBe("editor");
    expect(runtime.name).toBe("editor");
    expect(runtime.controller).toBeInstanceOf(Object);
    expect(runtime.controller.has("pane-a")).toBe(false);
    runtime.dispose();
  });

  it("registers, enumerates, and unregisters controllers by pane id", () => {
    const runtime: EditorRuntimeActivation = activateEditorRuntime();
    const entries: unknown[] = [];
    const first = fakeController(entries);
    const second = fakeController(entries);
    const seen: string[] = [];
    runtime.controller.subscribe(() => seen.push("changed"));

    const registration = runtime.controller.register("pane-a", first);
    runtime.controller.register("pane-b", second);
    expect(runtime.controller.get("pane-a")).toBe(first);
    expect(runtime.controller.has("pane-b")).toBe(true);
    runtime.controller.forEach((controller, leafId) => {
      entries.push(["visit", leafId, controller === first || controller === second]);
    });
    registration.dispose();
    expect(runtime.controller.has("pane-a")).toBe(false);
    runtime.controller.unregister("pane-b");
    expect(runtime.controller.has("pane-b")).toBe(false);
    expect(seen).toEqual(["changed", "changed", "changed", "changed"]);
    runtime.dispose();
  });

  it("delegates registry operations to registered controllers", async () => {
    vi.useFakeTimers();
    const runtime: EditorRuntimeController =
      activateEditorRuntime().controller;
    const entries: unknown[] = [];
    const controller = fakeController(entries);
    runtime.register("pane-a", controller);

    expect(runtime.findByPath("note.md")).toBe(controller);
    expect(runtime.getLatestDocText("note.md")).toBe("latest text");

    const changes = { marker: "changes" } as never;
    runtime.broadcastChanges("note.md", changes);
    runtime.reloadPath("note.md");
    runtime.rekeyPaths([{ from: "old.md", to: "new.md" }]);
    runtime.notifyStatus("saved");

    expect(entries).toContainEqual(["remote", "note.md", changes]);
    expect(entries).toContainEqual(["invalidate", "note.md"]);
    expect(entries).toContainEqual(["reload", "note.md"]);
    expect(entries).toContainEqual(["rename", "old.md", "new.md"]);
    expect(entries).toContainEqual(["status", "saved"]);
    runtime.dispose();
  });

  it("reset clears controllers while keeping subscriptions", () => {
    const runtime = activateEditorRuntime();
    const notifications: number[] = [];
    runtime.controller.subscribe(() => notifications.push(notifications.length));
    runtime.controller.register("pane-a", fakeController([]));

    runtime.reset();
    expect(runtime.controller.has("pane-a")).toBe(false);
    expect(notifications).toEqual([0, 1]);

    runtime.controller.register("pane-a", fakeController([]));
    expect(notifications).toEqual([0, 1, 2]);
    runtime.dispose();
  });

  it("clears and resolves pending paste/composer state on store dispose/reset", () => {
    const paste = createPasteAsPickerStore();
    const composer = createComposerOverlayStore();
    installPasteAsPickerStore(paste);
    installComposerOverlayStore(composer);
    const resolvePaste = vi.fn();
    const resolveComposer = vi.fn();
    showPasteAsPicker(
      {
        options: [{ id: "plain-text", label: "Plain text" }],
        defaultId: "plain-text",
        anchor: { x: 0, y: 0 },
      } as never,
      resolvePaste,
    );
    showComposerStep(
      {
        sessionId: 1,
        flowId: "flow",
        policy: "eager",
        step: {
          id: "priority",
          title: "Priority",
          surface: "list",
          options: [{ id: "low", label: "Low", insert: "x" }],
        },
        anchor: { from: 0, to: 0, assoc: -1 },
        index: 0,
        draft: [],
        observeRect: () => () => {},
      } as never,
      resolveComposer,
    );
    expect(getPendingPasteAs()).not.toBeNull();
    expect(getComposerStep()).not.toBeNull();

    paste.dispose();
    composer.dispose();
    expect(resolvePaste).toHaveBeenCalledWith(null);
    expect(resolveComposer).toHaveBeenCalledWith(null);
    expect(getPendingPasteAs()).toBeNull();
    expect(getComposerStep()).toBeNull();

    const nextPaste = createPasteAsPickerStore();
    const nextComposer = createComposerOverlayStore();
    installPasteAsPickerStore(nextPaste);
    installComposerOverlayStore(nextComposer);
    const resolveResetPaste = vi.fn();
    const resolveResetComposer = vi.fn();
    showPasteAsPicker(
      {
        options: [{ id: "plain-text", label: "Plain text" }],
        defaultId: "plain-text",
        anchor: { x: 0, y: 0 },
      } as never,
      resolveResetPaste,
    );
    showComposerStep(
      {
        sessionId: 2,
        flowId: "flow",
        policy: "eager",
        step: {
          id: "priority",
          title: "Priority",
          surface: "list",
          options: [{ id: "low", label: "Low", insert: "x" }],
        },
        anchor: { from: 0, to: 0, assoc: -1 },
        index: 0,
        draft: [],
        observeRect: () => () => {},
      } as never,
      resolveResetComposer,
    );
    nextPaste.reset();
    nextComposer.reset();
    expect(resolveResetPaste).toHaveBeenCalledWith(null);
    expect(resolveResetComposer).toHaveBeenCalledWith(null);
    expect(getPendingPasteAs()).toBeNull();
    expect(getComposerStep()).toBeNull();
    installPasteAsPickerStore(null);
    installComposerOverlayStore(null);
  });

  it("dispose clears state, unsubscribes listeners, and fences later calls", async () => {
    const runtime = activateEditorRuntime();
    const notifications: number[] = [];
    runtime.controller.subscribe(() => notifications.push(notifications.length));
    runtime.controller.register("pane-a", fakeController([]));
    expect(notifications).toHaveLength(1);

    runtime.dispose();
    runtime.dispose();

    expect(notifications).toHaveLength(1);
    expect(runtime.controller.has("pane-a")).toBe(false);
    expect(runtime.controller.get("pane-a")).toBeUndefined();
    expect(runtime.controller.findByPath("note.md")).toBeUndefined();
    expect(runtime.controller.getLatestDocText("note.md")).toBeUndefined();

    const registration = runtime.controller.register("pane-b", fakeController([]));
    expect(runtime.controller.has("pane-b")).toBe(false);
    registration.dispose();
    const unsubscribe = runtime.controller.subscribe(() => {
      notifications.push(99);
    });
    unsubscribe();
    runtime.controller.reset();
    runtime.controller.clear();
    expect(notifications).toHaveLength(1);
  });
});
