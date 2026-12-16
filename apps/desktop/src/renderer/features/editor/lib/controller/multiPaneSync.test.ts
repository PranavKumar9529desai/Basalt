import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { createEndpointTables } from "@workspace/platform";
import type { ViewServices, ViewTabInfo } from "@workspace/views";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";
import { EditorController } from "./controller";
import type { EditorControllerOptions, NoteIO } from "./types";

const editorControllerRegistry = new EditorControllerRegistry();

// Mock WASM loader so showTab resolves in node/jsdom
vi.mock("../../frontmatter", () => ({
  initFrontmatterWasm: vi.fn().mockResolvedValue(undefined),
  editFrontmatter: vi.fn(),
}));

async function flushTicks() {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
}

function makeStubServices(
  dirtyTabs: Set<string>,
  overrides: Partial<ViewServices> = {},
): ViewServices {
  return {
    endpoints: createEndpointTables({
      send: async () => ({ ok: true, value: undefined }),
      sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
      sendBytes: async () => ({ ok: true, value: undefined }),
      attachPort: () => {},
      shutdown: () => {},
      advanceGeneration: () => 0,
      adoptGeneration: () => {},
      snapshotGeneration: () => 0,
      pendingCount: 0,
      droppedFrames: 0,
    } as never),
    openNote: vi.fn(),
    markTabDirty: vi.fn((tabId, isDirty) => {
      if (isDirty) dirtyTabs.add(tabId);
      else dirtyTabs.delete(tabId);
    }),
    findLinkTarget: vi.fn(),
    revealFolder: vi.fn(),
    getOpenTabIds: () => new Set(),
    getOpenTabPaths: () => new Set(),
    getTabInfo: () => null,
    onTabStructureChanged: () => () => {},
    renameNote: vi.fn(),
    emitLifecycleEvent: vi.fn(),
    ...overrides,
  } as ViewServices;
}

function createPaneController(
  leafId: string,
  tab: ViewTabInfo,
  io: NoteIO,
  dirtyTabs: Set<string>,
): {
  controller: EditorController;
  parent: HTMLElement;
  view: EditorView;
} {
  const services = makeStubServices(dirtyTabs);
  const keybindingService = {
    registerAction: vi.fn(),
    unregisterAction: vi.fn(),
    setContext: vi.fn(),
  } as unknown as EditorControllerOptions["keybindingService"];

  const options: EditorControllerOptions = {
    leafId,
    io,
    services,
    keybindingService,
    currentTab: tab,
    setContextMenuState: () => {},
    onStatus: io.setStatus,
  };

  const controller = new EditorController(options);
  editorControllerRegistry.register(leafId, controller);

  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ parent });
  controller.setView(view);

  return { controller, parent, view };
}

describe("Multi-Pane Document Synchronization (ADR-016)", () => {
  const notePath = "workspace/idea.md";
  const tab1: ViewTabInfo = {
    id: "tab:idea-1",
    path: notePath,
    title: "idea",
  };
  const tab2: ViewTabInfo = {
    id: "tab:idea-2",
    path: notePath,
    title: "idea",
  };

  let io: NoteIO;
  let dirtyTabs: Set<string>;

  beforeEach(() => {
    vi.useFakeTimers();
    setEditorControllerRegistryForTest(editorControllerRegistry);
    editorControllerRegistry.clear();
    dirtyTabs = new Set<string>();
    io = {
      readFile: vi.fn().mockResolvedValue("Initial text"),
      saveFile: vi.fn().mockResolvedValue(undefined),
      setStatus: vi.fn(),
      setSaveStatus: vi.fn(),
      onFetchLinks: vi.fn().mockResolvedValue([]),
      onFetchTags: vi.fn().mockResolvedValue([]),
      runQuery: vi.fn().mockResolvedValue({ headers: [], rows: [] }),
      runTasksQuery: vi.fn().mockResolvedValue({ headers: [], rows: [] }),
      parseFrontmatter: vi.fn().mockReturnValue(null),
    };
  });

  afterEach(() => {
    editorControllerRegistry.clear();
    setEditorControllerRegistryForTest(null);
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("forwards typing from Pane 1 to Pane 2 in real time", async () => {
    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    const pane2 = createPaneController("pane-2", tab2, io, dirtyTabs);

    await flushTicks();
    expect(pane1.view.state.doc.toString()).toBe("Initial text");
    expect(pane2.view.state.doc.toString()).toBe("Initial text");

    // Type in Pane 1
    pane1.view.dispatch({
      changes: { from: 12, insert: " - modified" },
    });

    // Pane 2's document immediately synchronizes
    expect(pane1.view.state.doc.toString()).toBe("Initial text - modified");
    expect(pane2.view.state.doc.toString()).toBe("Initial text - modified");

    // Both tabs marked dirty
    expect(dirtyTabs.has(tab1.id)).toBe(true);
    expect(dirtyTabs.has(tab2.id)).toBe(true);

    pane1.controller.destroy();
    pane2.controller.destroy();
  });

  it("maintains independent undo stacks: undoing in Pane 2 does not undo Pane 1's edits", async () => {
    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    const pane2 = createPaneController("pane-2", tab2, io, dirtyTabs);

    await flushTicks();

    // User types " A" in Pane 1
    pane1.view.dispatch({
      changes: { from: 12, insert: " A" },
    });
    expect(pane1.view.state.doc.toString()).toBe("Initial text A");
    expect(pane2.view.state.doc.toString()).toBe("Initial text A");

    // User tries to undo in Pane 2: nothing typed locally in Pane 2, so undo is a no-op!
    const undoResult = undo(pane2.view);
    expect(undoResult).toBe(false);
    expect(pane2.view.state.doc.toString()).toBe("Initial text A");

    // User undos in Pane 1: reverts Pane 1's edit
    const pane1Undo = undo(pane1.view);
    expect(pane1Undo).toBe(true);
    expect(pane1.view.state.doc.toString()).toBe("Initial text");
    // Forwarded undo reverts Pane 2 as well
    expect(pane2.view.state.doc.toString()).toBe("Initial text");

    pane1.controller.destroy();
    pane2.controller.destroy();
  });

  it("mounts Pane 2 with in-memory live text when Pane 1 has uncommitted edits", async () => {
    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    await flushTicks();

    // Edit in Pane 1 before Pane 2 even exists
    pane1.view.dispatch({
      changes: { from: 12, insert: " (uncommitted)" },
    });
    expect(pane1.view.state.doc.toString()).toBe("Initial text (uncommitted)");

    // Now Pane 2 mounts (split leaf)
    const pane2 = createPaneController("pane-2", tab2, io, dirtyTabs);
    await flushTicks();

    // Pane 2 mounted with live in-memory doc, NOT stale disk text
    expect(pane2.view.state.doc.toString()).toBe("Initial text (uncommitted)");
    expect(pane2.controller.isDirty(tab2.id)).toBe(true);

    pane1.controller.destroy();
    pane2.controller.destroy();
  });

  it("coalesces autosaves to a single in-flight disk write across panes", async () => {
    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    const pane2 = createPaneController("pane-2", tab2, io, dirtyTabs);
    await flushTicks();

    // Both panes flush / save concurrently
    const savePromise1 = pane1.controller.saveTab(tab1.id);
    const savePromise2 = pane2.controller.saveTab(tab2.id);

    await Promise.all([savePromise1, savePromise2]);

    // Only 1 saveFile invocation occurred for this path
    expect(io.saveFile).toHaveBeenCalledTimes(1);
    expect(io.saveFile).toHaveBeenCalledWith(notePath, "Initial text");

    // Both tabs marked clean
    expect(dirtyTabs.has(tab1.id)).toBe(false);
    expect(dirtyTabs.has(tab2.id)).toBe(false);

    pane1.controller.destroy();
    pane2.controller.destroy();
  });

  it("preserves dirty state and queues follow-up write when typing occurs during in-flight save", async () => {
    const { promise: slowSavePromise, resolve: finishSlowSave } =
      Promise.withResolvers<void>();

    // First save is slow, second save resolves immediately
    io.saveFile = vi
      .fn()
      .mockImplementationOnce(() => slowSavePromise)
      .mockResolvedValueOnce(undefined);

    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    await flushTicks();

    // Start saving initial text
    const firstSavePromise = pane1.controller.saveTab(tab1.id);

    // User types " (edited mid-flight)" while save is in-flight
    pane1.view.dispatch({
      changes: { from: 12, insert: " (edited mid-flight)" },
    });

    // Complete the first slow save
    finishSlowSave();
    await firstSavePromise;
    await flushTicks();

    // Because concurrent edits arrived, the controller did not wipe dirty state
    // and a second save was triggered to persist the newer document
    expect(io.saveFile).toHaveBeenCalledTimes(2);
    expect(io.saveFile).toHaveBeenNthCalledWith(1, notePath, "Initial text");
    expect(io.saveFile).toHaveBeenNthCalledWith(
      2,
      notePath,
      "Initial text (edited mid-flight)",
    );

    pane1.controller.destroy();
  });
});
