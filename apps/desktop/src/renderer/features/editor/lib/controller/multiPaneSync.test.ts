import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { createEndpointTables } from "@workspace/platform";
import { DocumentAuthority, type ViewServices, type ViewTabInfo } from "@workspace/app-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";
import { EditorController } from "./controller";
import type { EditorControllerOptions, NoteIO } from "./types";
import {
  createEditorStatusStore,
  createLightboxStore,
  createNoteIOCache,
  createRenameSignalStore,
  createTableCursorStore,
} from "../../runtime";

const editorControllerRegistry = new EditorControllerRegistry();
let documentAuthority: DocumentAuthority;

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
  _dirtyTabs: Set<string>,
  overrides: Partial<ViewServices> = {},
): ViewServices {
  return {
    noteIoCache: createNoteIOCache(),
    editorStatus: createEditorStatusStore(),
    tableCursor: createTableCursorStore(),
    renameSignal: createRenameSignalStore(),
    lightbox: createLightboxStore(),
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
    findLinkTarget: vi.fn(),
    revealFolder: vi.fn(),
    getOpenTabIds: () => new Set(),
    getOpenTabPaths: () => new Set(),
    getTabInfo: () => null,
    onTabStructureChanged: () => () => {},
    renameNote: vi.fn(),
    emitLifecycleEvent: vi.fn(),
    documentAuthority,
    ...overrides,
  } as ViewServices;
}

function createPaneController(
  leafId: string,
  tab: ViewTabInfo,
  io: NoteIO,
  _dirtyTabs: Set<string>,
  registerInRegistry = true,
  serviceOverrides: Partial<ViewServices> = {},
): {
  controller: EditorController;
  parent: HTMLElement;
  view: EditorView;
} {
  const services = makeStubServices(_dirtyTabs, serviceOverrides);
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
  if (registerInRegistry) editorControllerRegistry.register(leafId, controller);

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
    documentAuthority = new DocumentAuthority();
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
    documentAuthority.dispose();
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

    // Both controllers report the path dirty
    expect(pane1.controller.isPathDirty(tab1.path)).toBe(true);
    expect(pane2.controller.isPathDirty(tab2.path)).toBe(true);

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

  it("shares one baseline: a clean sibling adopts, a dirty sibling conflicts, quit flushes through the authority", async () => {
    let disk = "Initial text";
    let revNum = 1;
    const revOf = () => `r${revNum}`;
    io.readFileWithRev = vi.fn(async () => ({ content: disk, rev: revOf() }));
    io.saveFileWithRev = vi.fn(
      async (
        _path: string,
        content: string,
        options?: { expectedRev?: string | null; force?: boolean },
      ) => {
        if (!options?.force && (options?.expectedRev ?? null) !== revOf()) {
          throw Object.assign(new Error("stale write"), { code: "conflict" });
        }
        disk = content;
        revNum += 1;
        return { content, rev: revOf() };
      },
    );

    const paneA = createPaneController("pane-auth-a", tab1, io, dirtyTabs);
    // Not registered: this sibling holds its own CM state, so it does not
    // receive pane A's live change broadcasts and stays CLEAN while A edits.
    const paneB = createPaneController("pane-auth-b", tab2, io, dirtyTabs, false);
    await flushTicks();
    expect(paneA.controller.getBaselineRev(notePath)).toBe("r1");
    expect(paneB.controller.getBaselineRev(notePath)).toBe("r1");

    // A saves; the clean sibling adopts the written bytes on the shared path.
    paneA.view.dispatch({
      changes: { from: paneA.view.state.doc.length, insert: " A1" },
    });
    await paneA.controller.saveTab(tab1.id);
    expect(io.saveFileWithRev).toHaveBeenLastCalledWith(
      notePath,
      "Initial text A1",
      { expectedRev: "r1", force: false },
    );
    expect(paneB.view.state.doc.toString()).toBe("Initial text A1");
    expect(paneB.controller.getBaselineRev(notePath)).toBe("r2");

    // B edits, A saves again: the dirty sibling conflicts BEFORE any reload.
    paneB.view.dispatch({
      changes: { from: paneB.view.state.doc.length, insert: " B1" },
    });
    paneA.view.dispatch({
      changes: { from: paneA.view.state.doc.length, insert: " A2" },
    });
    await paneA.controller.saveTab(tab1.id);
    expect(paneB.view.state.doc.toString()).toBe("Initial text A1 B1");
    expect(paneB.controller.hasConflict(notePath)).toBe(true);
    expect(paneA.controller.getBaselineRev(notePath)).toBe("r3");

    paneA.controller.destroy();
    paneA.parent.remove();
    paneB.controller.destroy();
    paneB.parent.remove();
  });

  it("quit flushes a dirty editor through the one authority barrier", async () => {
    let disk = "Initial text";
    let revNum = 1;
    io.readFileWithRev = vi.fn(async () => ({ content: disk, rev: `r${revNum}` }));
    io.saveFileWithRev = vi.fn(async (_path: string, content: string) => {
      disk = content;
      revNum += 1;
      return { content, rev: `r${revNum}` };
    });

    const pane = createPaneController("pane-quit", tab1, io, dirtyTabs);
    await flushTicks();
    pane.view.dispatch({
      changes: { from: pane.view.state.doc.length, insert: " edit" },
    });
    expect(pane.controller.getDirtyDocPaths()).toEqual([notePath]);

    const stillDirty = await documentAuthority.flushAll();

    expect(stillDirty).toEqual([]);
    expect(io.saveFileWithRev).toHaveBeenLastCalledWith(
      notePath,
      "Initial text edit",
      { expectedRev: "r1", force: false },
    );
    expect(disk).toBe("Initial text edit");
    pane.controller.destroy();
    pane.parent.remove();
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

  it("updates an embedded note live from another pane's unsaved edits", async () => {
    const hostPath = "workspace/host.md";
    const hostTab: ViewTabInfo = {
      id: "tab:host",
      path: hostPath,
      title: "host",
    };
    io.readFile = vi.fn(async (path: string) =>
      path === hostPath ? "![[idea]]" : "Initial text",
    );
    const pane1 = createPaneController("pane-1", tab1, io, dirtyTabs);
    const pane2 = createPaneController("pane-2", hostTab, io, dirtyTabs, true, {
      findLinkTarget: (target) =>
        target === "idea"
          ? { path: notePath, type: "note", name: "idea" }
          : undefined,
      getOpenTabPaths: () => new Set([notePath]),
    });
    await flushTicks();
    const body = () => pane2.view.dom.querySelector(".cm-note-embed-body");
    expect(body()?.textContent).toContain("Initial text");

    pane1.view.dispatch({ changes: { from: 12, insert: " edited" } });
    // The registry emits the path only; the pane pulls the live text on the
    // next frame.
    await vi.advanceTimersByTimeAsync(20);
    await flushTicks();
    expect(body()?.textContent).toContain("Initial text edited");

    // The nested view is patched in place: same editor content DOM.
    const content = body()?.querySelector(".cm-content");
    pane1.view.dispatch({ changes: { from: 12, insert: " again" } });
    await vi.advanceTimersByTimeAsync(20);
    await flushTicks();
    expect(body()?.textContent).toContain("again");
    expect(body()?.querySelector(".cm-content")).toBe(content);

    pane1.controller.destroy();
    pane1.parent.remove();
    pane2.controller.destroy();
    pane2.parent.remove();
  });
});
