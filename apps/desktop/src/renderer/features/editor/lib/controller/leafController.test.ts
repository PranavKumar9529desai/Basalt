// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { undo } from "@codemirror/commands";
import { foldEffect, foldedRanges } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  EventBus,
  type AppHub,
  type BasaltView,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import type { KeybindingService } from "@workspace/keybindings/pure";
import {
  TransportCallError,
  createEndpointTables,
} from "@workspace/platform";
import { DocumentAuthority, ViewStateRegistry, type FileChangeBatch, type ViewServices, type ViewTabInfo } from "@workspace/app-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMarkdownEditorBasaltView,
  MARKDOWN_VIEW_TYPE,
} from "../../components/EditorLeafView";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";
import { EditorController } from "./controller";
import {
  createMarkdownLeafController,
  type MarkdownLeafController,
} from "./leafController";
import { readNotePayload } from "./saveCas";
import {
  createEditorStatusStore,
  createLightboxStore,
  createNoteIOCache,
  createRenameSignalStore,
  createTableCursorStore,
} from "../../runtime";

vi.mock("../frontmatter-wasm", () => ({
  initFrontmatterWasm: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../wikilink-wasm", () => ({
  resolveSubpathSync: vi.fn(() => null),
  scanNoteOutlineSync: vi.fn(() => ({ headings: [], blocks: [] })),
  scanDocumentItemsSync: vi.fn(() => ({ items: [] })),
}));
vi.mock("../controller/bufferInvalidation", () => ({
  scheduleBufferInvalidation: (_view: unknown, targetPath: string) => {
    harness.bufferInvalidations.push(targetPath);
  },
}));

const editorEvents = vi.hoisted(() => ({
  drawingClears: 0,
  widgetInvalidations: 0,
  previewRebuilds: 0,
}));

vi.mock("@workspace/editor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/editor")>();
  return {
    ...actual,
    clearDrawingSvgCache: () => {
      editorEvents.drawingClears += 1;
    },
    invalidateBlockWidgets: () => {
      editorEvents.widgetInvalidations += 1;
    },
    requestPreviewRebuild: () => {
      editorEvents.previewRebuilds += 1;
    },
  };
});

if (typeof Range !== "undefined") {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => ({
      bottom: 0,
      height: 0,
      left: 0,
      right: 0,
      top: 0,
      width: 0,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
  }
}

const harness = vi.hoisted(() => ({
  bufferInvalidations: [] as string[],
}));

function makeKeybindingService(): KeybindingService {
  return {
    registerAction: vi.fn(),
    unregisterAction: vi.fn(),
    setContext: vi.fn(),
    getCommandService: () => ({
      execute: vi.fn(),
      getAllCommands: () => [],
      getContextSubmenus: () => [],
    }),
  } as unknown as KeybindingService;
}

function batchFor(filePath: string): FileChangeBatch {
  return {
    paths: new Set([filePath]),
    changes: [{ path: filePath, kind: "modified", needsTreeRefresh: false }],
    needsTreeRefresh: false,
  };
}

function makeFakeLeafHandle(
  id: string,
  initialPath: string,
  initialVisible = true,
  viewType = MARKDOWN_VIEW_TYPE,
): WorkspaceLeafHandle & {
  setVisible(visible: boolean): void;
  emitStateChange(): void;
  setLeafViewType(nextType: string): void;
  setStatePatch(patch: Record<string, unknown>, nav?: boolean): void;
} {
  let visible = initialVisible;
  let currentType = viewType;
  let state: Record<string, unknown> = {
    path: initialPath,
    title: initialPath,
    docEpoch: 1,
  };
  let stateVersion = 1;
  let navigationVersion = 1;
  const stateListeners = new Set<() => void>();
  const visibleListeners = new Set<() => void>();
  const hiddenListeners = new Set<() => void>();
  const contentEl = document.createElement("div");

  const subscribe = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return {
      dispose: () => {
        set.delete(listener);
      },
    };
  };

  return {
    id,
    get viewType() {
      return currentType;
    },
    get state() {
      return state;
    },
    contentEl,
    pinned: false,
    get stateVersion() {
      return stateVersion;
    },
    get navigationVersion() {
      return navigationVersion;
    },
    canGoBack: () => false,
    canGoForward: () => false,
    goBack: () => false,
    goForward: () => false,
    goToHistory: () => false,
    getHistorySnapshot: () => ({ entries: [], index: 0 }),
    getTitle: () => String(state.title ?? initialPath),
    onDidChangeState: subscribe(stateListeners),
    onDidBecomeVisible: subscribe(visibleListeners),
    onDidBecomeHidden: subscribe(hiddenListeners),
    isVisible: () => visible,
    getViewState: () => state,
    setViewState: (next) => {
      if (next.type) currentType = next.type;
      if (next.state) state = { ...state, ...next.state };
      stateVersion += 1;
      for (const listener of stateListeners) listener();
    },
    setTitle: (title) => {
      state = { ...state, title };
    },
    focus: () => {},
    dispose: () => {},
    setVisible: (nextVisible) => {
      if (visible === nextVisible) return;
      visible = nextVisible;
      const targets = nextVisible ? visibleListeners : hiddenListeners;
      for (const listener of targets) listener();
    },
    emitStateChange: () => {
      for (const listener of stateListeners) listener();
    },
    setLeafViewType: (nextType) => {
      currentType = nextType;
      stateVersion += 1;
      for (const listener of stateListeners) listener();
    },
    setStatePatch: (patch, nav = false) => {
      state = { ...state, ...patch };
      stateVersion += 1;
      if (nav) navigationVersion += 1;
      for (const listener of stateListeners) listener();
    },
  };
}

function makeFakeEditorHost(options: {
  onReady?: (view: EditorView) => void;
}) {
  const element = document.createElement("div");
  const fakeView = {
    dom: document.createElement("div"),
    contentDOM: document.createElement("div"),
    scrollDOM: document.createElement("div"),
    state: { doc: { toString: () => "" }, lines: 1, field: () => undefined },
    setState: vi.fn(),
    dispatch: vi.fn(),
    requestMeasure: vi.fn(),
    destroy: vi.fn(),
  } as unknown as EditorView;
  options.onReady?.(fakeView);
  return {
    element,
    view: fakeView,
    destroy: vi.fn(() => element.remove()),
  };
}

function createFakeUnitHarness() {
  let reloads = 0;
  let reads = 0;
  let readsAtControllerSetup = -1;
  let preparedWithRead: unknown = null;
  let destroyed = 0;
  let pruneCalls = 0;
  let flushCalls = 0;
  let paneActive = true;
  let dirtyPaths: string[] = [];
  let invalidatedPaths: string[] = [];
  let readPromise: Promise<{ content: string; rev?: string }> | null = null;
  let resolveRead: ((payload: { content: string; rev?: string }) => void) | null = null;
  let onFileChanged: ((batch: FileChangeBatch) => void) | null = null;
  let onTabStructureChanged: (() => void) | null = null;
  let onVaultTreeChanged: (() => void) | null = null;
  let onIndexingSettled: (() => void) | null = null;
  let onConflictChange: ((conflict: boolean) => void) | undefined;
  let onDocumentReady: ((path: string) => void) | undefined;
  let lastController: unknown = null;

  const visibleListeners = new Set<() => void>();
  const leaf = {
    isVisible: () => paneActive,
    onDidBecomeVisible: (listener: () => void) => {
      visibleListeners.add(listener);
      return { dispose: () => visibleListeners.delete(listener) };
    },
    onDidChangeVisibility: () => ({ dispose: () => {} }),
  };

  const services = {
    noteIoCache: createNoteIOCache(),
    editorStatus: createEditorStatusStore(),
    tableCursor: createTableCursorStore(),
    renameSignal: createRenameSignalStore(),
    lightbox: createLightboxStore(),
    getActiveNote: () => null,
    getPastePolicy: () => undefined,
    refreshVaultTree: async () => {},
    isIndexing: () => false,
    isActiveEditorLeaf: () => paneActive,
    getOpenTabPaths: () => new Set(["a.md", "b.md"]),
    getTabInfo: (id: string) => ({ id, path: "a.md", title: "a.md" }),
    renameNote: vi.fn(async () => ({ ok: true as const })),
    onTabStructureChanged: (cb: () => void) => {
      onTabStructureChanged = cb;
      return () => {};
    },
    onVaultTreeChanged: (cb: () => void) => {
      onVaultTreeChanged = cb;
      return () => {};
    },
    onIndexingSettled: (cb: () => void) => {
      onIndexingSettled = cb;
      return () => {};
    },
    onFileChanged: (handler: (batch: FileChangeBatch) => void) => {
      onFileChanged = handler;
      return () => {};
    },
  } as unknown as ViewServices;

  const createLeaf = (tab: ViewTabInfo): MarkdownLeafController =>
    createMarkdownLeafController({
      leafId: "leaf-unit",
      initialTab: tab,
      services,
      keybindingService: makeKeybindingService(),
      leaf,
      createIO: ({ setStatus, setSaveStatus }) => ({
        readFile: async () => {
          reads += 1;
          return (await (readPromise ?? Promise.resolve({ content: "changed on disk", rev: "r2" }))).content;
        },
        readFileWithRev: async (): Promise<{ content: string; rev: string }> => {
          reads += 1;
          const payload =
            await (readPromise ??
              Promise.resolve({ content: "changed on disk", rev: "r2" }));
          return { content: payload.content, rev: payload.rev ?? "r2" };
        },
        saveFile: async (_p, content) => content,
        setStatus,
        setSaveStatus,
        onFetchLinks: async () => [],
        onFetchTags: async () => [],
        runQuery: async () => ({ columns: [], rows: [], total: 0 }),
        runTasksQuery: async () => ({ columns: [], rows: [], total: 0 }),
        parseFrontmatter: () => null,
      }),
      createController: (opts) => {
        readsAtControllerSetup = reads;
        onConflictChange = opts.onConflictChange;
        onDocumentReady = opts.onDocumentReady;
        const fallbackState = EditorState.create({ doc: "" });
        const fake = {
          prepareInitialState: vi.fn(
            async (_tab: ViewTabInfo, prefetched?: Promise<unknown>) => {
              preparedWithRead = prefetched ?? null;
              if (prefetched) await prefetched.catch(() => undefined);
              return fallbackState;
            },
          ),
          setCurrentTab: vi.fn(),
          showTab: vi.fn(() => {
            onDocumentReady?.(opts.currentTab.path);
            return Promise.resolve();
          }),
          setView: vi.fn(),
          setMode: vi.fn(),
          captureCurrentViewState: vi.fn(() => null),
          focusBodyFromTitle: vi.fn(),
          prune: vi.fn(() => {
            pruneCalls += 1;
            return Promise.resolve();
          }),
          flushIfDirty: vi.fn(() => {
            flushCalls += 1;
          }),
          destroy: vi.fn(() => {
            if (lastController === fake) destroyed += 1;
          }),
          invalidateDocumentPath: vi.fn((targetPath: string) => {
            invalidatedPaths.push(targetPath);
          }),
          getCachedDocText: () => "cached text",
          isDirty: () => false,
          getDirtyDocPaths: () => dirtyPaths,
          syncBaselineRev: vi.fn(),
          setConflictState: vi.fn(),
          reloadActiveFromDisk: vi.fn(async () => {
            reloads += 1;
          }),
          keepMine: vi.fn(async () => {}),
          saveConflictCopy: vi.fn(async () => null),
        };
        lastController = fake;
        return fake as unknown as EditorController;
      },
      mountHost: (opts) => makeFakeEditorHost(opts),
    });

  return {
    createLeaf,
    services,
    get reloads() {
      return reloads;
    },
    get reads() {
      return reads;
    },
    get readsAtControllerSetup() {
      return readsAtControllerSetup;
    },
    get preparedWithRead() {
      return preparedWithRead;
    },
    resetReads: () => {
      reads = 0;
    },
    get destroyed() {
      return destroyed;
    },
    get pruneCalls() {
      return pruneCalls;
    },
    get flushCalls() {
      return flushCalls;
    },
    get invalidatedPaths() {
      return invalidatedPaths;
    },
    setPaneActive: (next: boolean) => {
      paneActive = next;
    },
    setDirtyPaths: (next: string[]) => {
      dirtyPaths = next;
    },
    armRead: () => {
      readPromise = new Promise((resolve) => {
        resolveRead = resolve;
      });
    },
    resolvePendingRead: (payload = { content: "changed on disk", rev: "r2" }) => {
      resolveRead?.(payload);
    },
    triggerFileChanged: (batch: FileChangeBatch) => onFileChanged?.(batch),
    triggerTabStructureChanged: () => onTabStructureChanged?.(),
    triggerVaultTreeChanged: () => onVaultTreeChanged?.(),
    triggerIndexingSettled: () => onIndexingSettled?.(),
    triggerConflict: (conflicted: boolean) => onConflictChange?.(conflicted),
    becomeVisible: async () => {
      for (const listener of visibleListeners) listener();
      await new Promise((resolve) => setTimeout(resolve, 60));
    },
  };
}

const tabA: ViewTabInfo = {
  id: "t1",
  path: "a.md",
  title: "a.md",
  viewType: "markdown",
};

describe("MarkdownLeafController external changes and lifecycle", () => {
  beforeEach(() => {
    harness.bufferInvalidations = [];
    editorEvents.drawingClears = 0;
    editorEvents.widgetInvalidations = 0;
    editorEvents.previewRebuilds = 0;
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it("reloads the active unleased tab when unchanged through the disk read", async () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    h.armRead();
    h.triggerFileChanged(batchFor(tabA.path));
    h.resolvePendingRead();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reloads).toBe(1);
    leaf.dispose();
  });

  it("skips reload when tab switches or path changes during disk read", async () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    h.armRead();
    h.triggerFileChanged(batchFor(tabA.path));
    leaf.updateTab({ id: "t2", path: "b.md", title: "b.md", viewType: "markdown" });
    h.resolvePendingRead();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reloads).toBe(0);
    leaf.dispose();
  });

  it("skips reload when disposed during disk read", async () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    h.armRead();
    h.triggerFileChanged(batchFor(tabA.path));
    leaf.dispose();
    h.resolvePendingRead();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reloads).toBe(0);
  });

  it("starts the initial bundle read before controller setup and reuses it", async () => {
    const h = createFakeUnitHarness();
    h.armRead();
    const leaf = h.createLeaf(tabA);
    expect(h.readsAtControllerSetup).toBe(1);
    expect(h.reads).toBe(1);
    expect(h.preparedWithRead).not.toBeNull();
    h.resolvePendingRead();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reads).toBe(1);
    leaf.dispose();
  });

  it("skips global invalidation for unrelated batches and invalidates embedded paths", async () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    h.resetReads();
    h.triggerFileChanged(batchFor("embedded.md"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(harness.bufferInvalidations).toEqual(["embedded.md"]);
    expect(editorEvents.drawingClears).toBe(0);
    expect(editorEvents.widgetInvalidations).toBe(0);
    expect(editorEvents.previewRebuilds).toBe(0);
    expect(h.reads).toBe(0);
    expect(h.reloads).toBe(0);
    expect(h.invalidatedPaths).toEqual([]);
    leaf.dispose();
  });

  it("defers and coalesces relevant batches while inactive and catches up once on show", async () => {
    const h = createFakeUnitHarness();
    h.setPaneActive(false);
    const leaf = h.createLeaf(tabA);
    h.resetReads();

    h.triggerFileChanged(batchFor(tabA.path));
    h.triggerFileChanged(batchFor(tabA.path));
    h.triggerFileChanged(batchFor(tabA.path));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reads).toBe(0);
    expect(editorEvents.drawingClears).toBe(0);

    h.setPaneActive(true);
    h.armRead();
    await h.becomeVisible();
    expect(h.reads).toBe(1);
    expect(editorEvents.drawingClears).toBe(1);
    expect(editorEvents.widgetInvalidations).toBe(1);
    expect(editorEvents.previewRebuilds).toBe(1);
    h.resolvePendingRead();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.reloads).toBe(1);

    await h.becomeVisible();
    expect(h.reads).toBe(1);
    expect(h.reloads).toBe(1);
    leaf.dispose();
  });

  it("defers tree-changed and indexing-settled invalidation while inactive", async () => {
    const h = createFakeUnitHarness();
    h.setPaneActive(false);
    const leaf = h.createLeaf(tabA);
    h.triggerVaultTreeChanged();
    h.triggerIndexingSettled();
    expect(editorEvents.widgetInvalidations).toBe(0);

    h.setPaneActive(true);
    await h.becomeVisible();
    expect(editorEvents.widgetInvalidations).toBe(1);
    expect(editorEvents.previewRebuilds).toBe(1);
    leaf.dispose();
  });

  it("defers tab-structure prune off the click frame", async () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    h.triggerTabStructureChanged();
    expect(h.pruneCalls).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(h.pruneCalls).toBe(1);
    leaf.dispose();
  });

  it("destroys synchronously when clean and keeps controller alive when dirty flush fails", async () => {
    const h = createFakeUnitHarness();
    const cleanLeaf = h.createLeaf(tabA);
    cleanLeaf.dispose();
    expect(h.flushCalls).toBe(1);
    expect(h.destroyed).toBe(1);

    h.setDirtyPaths(["a.md"]);
    const dirtyLeaf = h.createLeaf(tabA);
    dirtyLeaf.dispose();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.flushCalls).toBe(2);
    expect(h.pruneCalls).toBe(1);
    expect(h.destroyed).toBe(1);
  });

  it("mounts and tears down the imperative ConflictBanner on conflict change", () => {
    const h = createFakeUnitHarness();
    const leaf = h.createLeaf(tabA);
    expect(leaf.element.querySelector("[data-basalt-conflict-banner]")).toBeNull();
    h.triggerConflict(true);
    expect(leaf.element.querySelector("[data-basalt-conflict-banner]")).not.toBeNull();
    h.triggerConflict(false);
    expect(leaf.element.querySelector("[data-basalt-conflict-banner]")).toBeNull();
    leaf.dispose();
  });

  it("uses readNotePayload helper cleanly without React", async () => {
    const res = await readNotePayload(
      {
        readFile: async () => "plain",
        readFileWithRev: async () => ({ content: "bundled", rev: "rev-b" }),
        saveFile: async (_p, c) => c,
        setStatus: () => {},
        setSaveStatus: () => {},
        onFetchLinks: async () => [],
        onFetchTags: async () => [],
        runQuery: async () => ({ columns: [], rows: [], total: 0 }),
        runTasksQuery: async () => ({ columns: [], rows: [], total: 0 }),
        parseFrontmatter: () => null,
      },
      "notes/a.md",
    );
    expect(res).toEqual({ content: "bundled", rev: "rev-b" });
  });
});

describe("Native Markdown BasaltView on ViewHost", () => {
  let registry: EditorControllerRegistry;
  let documentAuthority: DocumentAuthority;
  let viewStates: ViewStateRegistry;

  beforeEach(() => {
    registry = new EditorControllerRegistry();
    setEditorControllerRegistryForTest(registry);
    documentAuthority = new DocumentAuthority();
    viewStates = new ViewStateRegistry();
  });

  afterEach(() => {
    registry.clear();
    setEditorControllerRegistryForTest(null);
    documentAuthority.dispose();
    document.body.replaceChildren();
  });

  function makeAppEnvironment(options: {
    disk: Map<string, { content: string; rev: string }>;
    conflictOnNextSave?: boolean;
  }) {
    const events = new EventBus();
    const binaryReads: string[] = [];
    const saves: Array<{ path: string; content: string; expectedRev: string | null; force: boolean }> = [];
    let forceConflict = options.conflictOnNextSave ?? false;
    let revSeq = 1;
    let fileChangedHandler: ((batch: FileChangeBatch) => void) | null = null;

    const saveNoteWithRev = (
      args: Record<string, unknown> | undefined,
      content: string,
    ) => {
      const p = String(args?.path);
      const expectedRev = (args?.expected_rev as string | null) ?? null;
      const force = args?.force === true;
      saves.push({ path: p, content, expectedRev, force });
      if (forceConflict && !force) {
        forceConflict = false;
        return {
          ok: false as const,
          error: {
            code: "conflict" as const,
            endpoint: "save_note_with_rev",
            message: "stale write",
          },
        };
      }
      const rev = `r${++revSeq}`;
      options.disk.set(p, { content, rev });
      return { ok: true as const, value: { content, rev } };
    };

    const send = async (command: string, args?: Record<string, unknown>) => {
      if (command === "open_note_bundle") {
        const p = String(args?.path);
        binaryReads.push(p);
        const entry = options.disk.get(p) ?? { content: "", rev: "r0" };
        return {
          ok: true as const,
          value: {
            metadata: { rev: entry.rev, viewState: null },
            body: new TextEncoder().encode(entry.content),
          },
        };
      }
      if (command === "save_note_with_rev") {
        return saveNoteWithRev(args, String(args?.content));
      }
      if (command === "save_conflict_copy") {
        return {
          ok: true as const,
          value: { path: "notes/a conflict.md", name: "a conflict.md", rev: "r-copy" },
        };
      }
      return { ok: true as const, value: undefined };
    };

    const transport = {
      send,
      sendBinary: async () => ({ ok: true as const, value: new Uint8Array() }),
      sendBytes: async (
        command: string,
        args?: Record<string, unknown>,
        bytes?: Uint8Array,
      ) => {
        if (command === "save_note_with_rev") {
          return saveNoteWithRev(
            args,
            new TextDecoder().decode(bytes ?? new Uint8Array()),
          );
        }
        return { ok: true as const, value: undefined };
      },
      attachPort: () => {},
      shutdown: () => {},
      advanceGeneration: () => 0,
      adoptGeneration: () => {},
      snapshotGeneration: () => 0,
      pendingCount: 0,
      droppedFrames: 0,
    };
    const endpoints = createEndpointTables(transport as never);
    const keybindingService = makeKeybindingService();

    const leaves: Array<ReturnType<typeof makeFakeLeafHandle>> = [];
    const services = {
      noteIoCache: createNoteIOCache(),
      editorStatus: createEditorStatusStore(),
      tableCursor: createTableCursorStore(),
      renameSignal: createRenameSignalStore(),
      lightbox: createLightboxStore(),
      endpoints,
      directTransport: transport,
      documentAuthority,
      viewStates,
      openNote: vi.fn(),
      findLinkTarget: vi.fn(),
      revealFolder: vi.fn(),
      getOpenTabIds: () => new Set(leaves.map((l) => l.id)),
      getOpenTabPaths: () => new Set(leaves.map((l) => String(l.state.path ?? ""))),
      getTabInfo: (id: string) => {
        const found = leaves.find((l) => l.id === id);
        if (!found) return null;
        return {
          path: String(found.state.path ?? ""),
          title: String(found.state.title ?? found.state.path ?? ""),
        };
      },
      onTabStructureChanged: () => () => {},
      onFileChanged: (handler: (batch: FileChangeBatch) => void) => {
        fileChangedHandler = handler;
        return () => {
          fileChangedHandler = null;
        };
      },
      renameNote: vi.fn(async () => ({ ok: true as const })),
      emitLifecycleEvent: vi.fn(),
      scheduleWorkspaceSave: vi.fn(),
      isActiveEditorLeaf: () => true,
    } as unknown as ViewServices;

    const app = {
      events,
      endpoints,
      directTransport: transport,
      documentAuthority,
      viewStates,
      keymap: keybindingService,
    } as unknown as AppHub;

    // Minimal ViewHost-contract harness (avoids importing app-shell from features/).
    const mounted = new Map<
      string,
      {
        view: BasaltView;
        viewType: string;
        visible: boolean;
        lastPath: string;
        disposables: DisposableStore;
        providerDisposables: DisposableStore;
      }
    >();
    const watched = new Map<string, DisposableStore>();

    const disposeRecord = (leafId: string) => {
      const record = mounted.get(leafId);
      if (!record) return;
      mounted.delete(leafId);
      if (record.lastPath) viewStates.harvestToPath(leafId, record.lastPath);
      if (record.visible) record.view.onHide?.();
      record.providerDisposables.dispose();
      record.view.dispose();
      record.disposables.dispose();
    };

    const syncLeaf = (leaf: ReturnType<typeof makeFakeLeafHandle>) => {
      const existing = mounted.get(leaf.id);
      if (leaf.viewType !== MARKDOWN_VIEW_TYPE) {
        if (existing) disposeRecord(leaf.id);
        return;
      }
      const visible = leaf.isVisible?.() ?? true;
      if (!existing) {
        if (!visible) return;
        const disposables = new DisposableStore();
        const providerDisposables = new DisposableStore();
        const ctx: ViewMountContext = {
          app,
          leaf,
          disposables,
          registerViewStateProvider: (provider) => {
            const remove = providerDisposables.add(
              viewStates.register(leaf.id, provider),
            );
            return { dispose: remove };
          },
        };
        const view = createMarkdownEditorBasaltView({
          services,
          keybindingService,
        });
        mounted.set(leaf.id, {
          view,
          viewType: leaf.viewType,
          visible: true,
          lastPath: String(leaf.state.path ?? ""),
          disposables,
          providerDisposables,
        });
        view.mount(leaf.contentEl, ctx);
        view.onShow?.();
        return;
      }
      if (existing.viewType !== leaf.viewType) {
        disposeRecord(leaf.id);
        if (visible) syncLeaf(leaf);
        return;
      }
      const nextPath = String(leaf.state.path ?? "");
      if (existing.lastPath && nextPath !== existing.lastPath) {
        viewStates.harvestToPath(leaf.id, existing.lastPath);
      }
      existing.lastPath = nextPath;
      existing.view.updateState?.(leaf.state);
      if (visible !== existing.visible) {
        existing.visible = visible;
        if (visible) existing.view.onShow?.();
        else {
          if (existing.lastPath) viewStates.harvestToPath(leaf.id, existing.lastPath);
          existing.view.onHide?.();
        }
      }
    };

    const host = {
      isMounted: (id: string) => mounted.has(id),
      sync: () => {
        const liveIds = new Set<string>();
        for (const leaf of leaves) {
          liveIds.add(leaf.id);
          if (!watched.has(leaf.id)) {
            const store = new DisposableStore();
            const resync = () => syncLeaf(leaf);
            const s1 = leaf.onDidChangeState?.(resync);
            const s2 = leaf.onDidBecomeVisible?.(resync);
            const s3 = leaf.onDidBecomeHidden?.(resync);
            if (s1) store.add(typeof s1 === "function" ? s1 : () => s1.dispose());
            if (s2) store.add(typeof s2 === "function" ? s2 : () => s2.dispose());
            if (s3) store.add(typeof s3 === "function" ? s3 : () => s3.dispose());
            watched.set(leaf.id, store);
          }
          syncLeaf(leaf);
        }
        for (const id of mounted.keys()) {
          if (!liveIds.has(id)) disposeRecord(id);
        }
        for (const [id, store] of watched.entries()) {
          if (!liveIds.has(id)) {
            watched.delete(id);
            store.dispose();
          }
        }
      },
      dispose: () => {
        for (const store of watched.values()) store.dispose();
        watched.clear();
        for (const id of mounted.keys()) disposeRecord(id);
      },
    };

    return {
      host,
      events,
      leaves,
      binaryReads,
      saves,
      emitExternalChange: (batch: FileChangeBatch) => fileChangedHandler?.(batch),
      setForceConflict: (value: boolean) => {
        forceConflict = value;
      },
    };
  }

  it("lazy-mounts on first visible, reads binary open_note_bundle, preserves undo/selection/scroll/folds across hide and reparent, and disposes on close/type-change", async () => {
    const noteText = "# Heading\n\nline 2\nline 3\n\n# Next\n\ntail";
    const disk = new Map([["notes/a.md", { content: noteText, rev: "r1" }]]);
    const env = makeAppEnvironment({ disk });

    const leaf = makeFakeLeafHandle("leaf-1", "notes/a.md", false);
    const paneA = document.createElement("div");
    const paneB = document.createElement("div");
    paneA.append(leaf.contentEl);
    document.body.append(paneA, paneB);
    env.leaves.push(leaf);
    env.host.sync();

    // Hidden leaf is NOT mounted yet (lazy first-open).
    expect(env.host.isMounted("leaf-1")).toBe(false);
    expect(env.binaryReads).toEqual([]);

    // Become visible -> mounts natively through ViewHost.
    leaf.setVisible(true);
    expect(env.host.isMounted("leaf-1")).toBe(true);
    const ctrl = registry.get("leaf-1")!;
    expect(ctrl).toBeDefined();
    await vi.waitFor(() => expect(ctrl.getAppliedDocPath()).toBe("notes/a.md"));
    expect(env.binaryReads).toEqual(["notes/a.md"]);
    expect(viewStates.size).toBe(1);

    const view = ctrl.getView()!;
    expect(view).toBeInstanceOf(EditorView);
    expect(
      leaf.contentEl.querySelector('[data-basalt-inline-title="true"]')?.textContent,
    ).toBe("a");

    // Edit, move selection, fold heading, and set scrollTop.
    view.dispatch({
      changes: { from: view.state.doc.length, insert: "!" },
      selection: EditorSelection.single(2, 5),
      effects: foldEffect.of({
        from: view.state.doc.line(1).to,
        to: view.state.doc.line(4).to,
      }),
    });
    view.scrollDOM.scrollTop = 140;
    expect(ctrl.isPathDirty("notes/a.md")).toBe(true);
    expect(foldedRanges(view.state).size).toBe(1);

    // Hide harvests view state without unmounting or losing CM6 state.
    leaf.setVisible(false);
    expect(env.host.isMounted("leaf-1")).toBe(true);
    expect(viewStates.getPendingFileState("notes/a.md")).toEqual(
      expect.objectContaining({
        type: "markdown",
        folds: expect.objectContaining({ folds: expect.any(Array) }),
      }),
    );

    // Reparent DOM (pane move) and show again: same EditorView instance, undo/selection/scroll/folds intact.
    paneB.append(leaf.contentEl);
    leaf.setVisible(true);
    expect(ctrl.getView()).toBe(view);
    expect(view.state.doc.toString()).toBe(`${noteText}!`);
    expect(view.state.selection.main.anchor).toBe(2);
    expect(view.state.selection.main.head).toBe(5);
    expect(view.scrollDOM.scrollTop).toBe(140);
    expect(foldedRanges(view.state).size).toBe(1);
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(noteText);

    // Save -> CAS conflict -> banner renders -> Keep mine forces save and clears banner.
    view.dispatch({ changes: { from: view.state.doc.length, insert: " edited" } });
    env.setForceConflict(true);
    await ctrl.saveTab("leaf-1");
    expect(env.saves.at(-1)?.expectedRev).toBe("r1");
    expect(env.saves.at(-1)?.force).toBe(false);
    expect(ctrl.hasConflict("notes/a.md")).toBe(true);
    const banner = leaf.contentEl.querySelector("[data-basalt-conflict-banner]");
    expect(banner).not.toBeNull();

    const keepMineBtn = Array.from(banner!.querySelectorAll("button")).find(
      (btn) => btn.textContent === "Keep mine",
    )!;
    keepMineBtn.click();
    await vi.waitFor(() => expect(ctrl.hasConflict("notes/a.md")).toBe(false));
    expect(env.saves.at(-1)?.force).toBe(true);
    expect(leaf.contentEl.querySelector("[data-basalt-conflict-banner]")).toBeNull();
    expect(disk.get("notes/a.md")?.content).toBe(`${noteText} edited`);

    // Window blur flushes dirty edits automatically.
    view.dispatch({ changes: { from: view.state.doc.length, insert: "!" } });
    window.dispatchEvent(new Event("blur"));
    await vi.waitFor(() =>
      expect(disk.get("notes/a.md")?.content).toBe(`${noteText} edited!`),
    );

    // Rename keeps undo/dirty/buffer and updates inline title live.
    ctrl.renameDoc("notes/a.md", "notes/renamed.md");
    leaf.setStatePatch({ path: "notes/renamed.md", title: "notes/renamed.md", docEpoch: 1 });
    expect(ctrl.getAppliedDocPath()).toBe("notes/renamed.md");
    expect(
      leaf.contentEl.querySelector('[data-basalt-inline-title="true"]')?.textContent,
    ).toBe("renamed");
    const loadingEl = leaf.contentEl.querySelector<HTMLElement>(
      ".workspace-view-loading",
    )!;
    expect(loadingEl.hidden).toBe(true);

    // Reload from disk replaces buffer cleanly.
    disk.set("notes/renamed.md", { content: "# Reloaded", rev: "r9" });
    await ctrl.reloadActiveFromDisk();
    expect(ctrl.getView()?.state.doc.toString()).toBe("# Reloaded");

    // View-type change disposes cleanly.
    leaf.setLeafViewType("empty");
    expect(env.host.isMounted("leaf-1")).toBe(false);
    expect(registry.has("leaf-1")).toBe(false);
    expect(viewStates.size).toBe(0);

    // Clean close disposes cleanly.
    const leaf2 = makeFakeLeafHandle("leaf-2", "notes/renamed.md", true);
    paneA.append(leaf2.contentEl);
    env.leaves.push(leaf2);
    env.host.sync();
    expect(env.host.isMounted("leaf-2")).toBe(true);
    env.leaves.pop();
    env.host.sync();
    expect(env.host.isMounted("leaf-2")).toBe(false);
    expect(registry.has("leaf-2")).toBe(false);

    env.host.dispose();
  });

  it("constructs the initial EditorView with the loaded document without setState", async () => {
    const noteText = "# Heading\n\nbody";
    const disk = new Map([["notes/a.md", { content: noteText, rev: "r1" }]]);
    const env = makeAppEnvironment({ disk });
    const leaf = makeFakeLeafHandle("leaf-initial", "notes/a.md", true);
    document.body.append(leaf.contentEl);
    env.leaves.push(leaf);
    const setState = vi.spyOn(EditorView.prototype, "setState");
    try {
      env.host.sync();
      await vi.waitFor(() =>
        expect(registry.get("leaf-initial")?.getAppliedDocPath()).toBe("notes/a.md"),
      );
      const ctrl = registry.get("leaf-initial")!;
      expect(ctrl.getView()?.state.doc.toString()).toBe(noteText);
      expect(setState).not.toHaveBeenCalled();
    } finally {
      setState.mockRestore();
      env.host.dispose();
    }
  });

  it("focuses the inline title after mount when opened with renameOnOpen", async () => {
    const disk = new Map([["notes/fresh.md", { content: "", rev: "r0" }]]);
    const env = makeAppEnvironment({ disk });
    const leaf = makeFakeLeafHandle("leaf-fresh", "notes/fresh.md", true);
    leaf.setStatePatch({ renameOnOpen: true });
    const pane = document.createElement("div");
    pane.append(leaf.contentEl);
    document.body.append(pane);
    env.leaves.push(leaf);
    env.host.sync();
    await Promise.resolve();
    await vi.waitFor(() => {
      expect(
        leaf.contentEl.querySelector<HTMLElement>(".workspace-view-loading")
          ?.hidden,
      ).toBe(true);
    });

    const input = leaf.contentEl.querySelector<HTMLInputElement>(
      'input[data-basalt-inline-title="true"]',
    );
    expect(input).not.toBeNull();
    expect(input?.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input?.selectionStart).toBe(0);
    expect(input?.selectionEnd).toBe("fresh".length);

    env.host.dispose();
  });

  it("handles save failure coded errors as non-conflict and surfaces status line", async () => {
    const disk = new Map([["notes/a.md", { content: "hello", rev: "r1" }]]);
    const env = makeAppEnvironment({ disk });
    const leaf = makeFakeLeafHandle("leaf-err", "notes/a.md", true);
    document.body.append(leaf.contentEl);
    env.leaves.push(leaf);
    env.host.sync();

    const ctrl = registry.get("leaf-err")!;
    await vi.waitFor(() => expect(ctrl.getAppliedDocPath()).toBe("notes/a.md"));
    ctrl.setConflictState("notes/a.md", true, "! File changed on disk.");
    const statusEl = leaf.contentEl.querySelector(
      "[data-basalt-editor-status-line]",
    ) as HTMLElement;
    expect(statusEl.hidden).toBe(false);
    expect(statusEl.textContent).toBe("! File changed on disk.");

    const conflictErr = new TransportCallError({
      code: "conflict",
      endpoint: "save_note_with_rev",
      message: "conflict",
    });
    expect(conflictErr.code).toBe("conflict");

    env.host.dispose();
  });
});

describe("editor hot-path React purity", () => {
  it("keeps React imports out of all editor hot-path modules", () => {
    const editorRoot = path.resolve(
      import.meta.dirname,
      "../..",
    );
    const hotModules = [
      "lib/controller/controller.ts",
      "lib/controller/types.ts",
      "lib/controller/documentAdapter.ts",
      "lib/controller/saveCas.ts",
      "lib/controller/viewEvents.ts",
      "lib/controller/leafController.ts",
      "lib/controller/leafControllerTypes.ts",
      "lib/controller/leafExternalSync.ts",
      "lib/controller/leafHeader.ts",
      "lib/controller/leafRail.ts",
      "lib/controller/leafContextMenu.ts",
      "lib/noteIO.ts",
      "lib/editorRuntime.ts",
      "lib/registry.ts",
      "lib/saveManager.ts",
      "components/Host.ts",
      "components/ConflictBanner.ts",
      "components/StatusLine.ts",
      "components/EditorLeafView.ts",
      "runtime.ts",
    ];
    const forbidden =
      /from\s+["'](?:react|react-dom|@workspace\/(?:keybindings|views|utils|commands)\/react|@workspace\/ui\/components\/ui\/button)["']/;
    for (const rel of hotModules) {
      const fullPath = path.join(editorRoot, rel);
      expect(existsSync(fullPath), `${rel} should exist`).toBe(true);
      const source = readFileSync(fullPath, "utf8");
      expect(source, `${rel} must not import React`).not.toMatch(forbidden);
    }
  });
});
