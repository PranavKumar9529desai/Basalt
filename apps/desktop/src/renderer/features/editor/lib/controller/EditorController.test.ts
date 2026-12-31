import { undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { foldEffect, foldedRanges } from "@codemirror/language";
import { currentCompletions, startCompletion } from "@codemirror/autocomplete";
import {
  DEFAULT_EDITOR_SETTINGS,
  foldSettingsFacet,
  renderModeFacet,
  type EditorSettings,
} from "@workspace/editor";
import { EditorView } from "@codemirror/view";
import { subpathFlashField } from "@workspace/editor/live-preview";
import { DocumentAuthority, savedTextFingerprint, ViewStateRegistry, type ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../../types";
import { createEndpointTables } from "@workspace/platform";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorController } from "./controller";
import { TransportCallError } from "@workspace/platform";

const conflictError = () =>
  new TransportCallError({
    code: "conflict",
    endpoint: "save_note_with_rev",
    message: "note changed on disk before save: /v/a.md",
  });
import { openLinkedNote } from "./linkFetch";
import { linkSurfaceConfig } from "./linkSurface";
import { resolveSubpathSync, scanNoteOutlineSync } from "../wikilink-wasm";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";

const editorControllerRegistry = new EditorControllerRegistry();
setEditorControllerRegistryForTest(editorControllerRegistry);
import type { EditorControllerOptions, NoteIO } from "./types";
import {
  createEditorStatusStore,
  createLightboxStore,
  createRenameSignalStore,
  createTableCursorStore,
} from "../../store";
import { AUTOSAVE_DEBOUNCE_MS } from "../saveManager";

// showTab awaits the frontmatter WASM loader, which can't resolve in vitest's
// SSR build (the `?init` import is a Vite-only URL). Stub it to resolve
// immediately so showTab's read-then-swap flow is what actually runs.
vi.mock("../frontmatter-wasm", () => ({
  initFrontmatterWasm: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../lib/frontmatter", () => ({
  initFrontmatterWasm: vi.fn().mockResolvedValue(undefined),
  editFrontmatter: vi.fn(),
}));
vi.mock("../wikilink-wasm", () => ({
  installSubpathResolver: vi.fn(),
  resolveSubpathSync: vi.fn(() => null),
  scanNoteOutlineSync: vi.fn(() => ({ headings: [], blocks: [] })),
  scanDocumentItemsSync: vi.fn(() => ({ items: [] })),
}));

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

function makeFakeView(doc = ""): {
  view: EditorView;
  lastState: { current: EditorState };
  scrollTop: { current: number };
} {
  const state = EditorState.create({ doc, extensions: [] });
  // Boxes so assertions read the CURRENT state/scroll, which setState mutates.
  const lastState = { current: state };
  const scrollTop = { current: 0 };
  const contentDOM = document.createElement("div");
  const fake = {
    state,
    contentDOM,
    scrollDOM: {
      get scrollTop() {
        return scrollTop.current;
      },
      set scrollTop(v: number) {
        scrollTop.current = v;
      },
    },
    setState(newState: EditorState) {
      lastState.current = newState;
      fake.state = newState;
    },
    dispatch(spec?: { selection?: { anchor: number }; effects?: unknown }) {
      if (spec?.effects) {
        fake.state = fake.state.update({
          effects: spec.effects as never,
        }).state;
        lastState.current = fake.state;
      }
      void spec?.selection?.anchor;
    },
  };
  return { view: fake as unknown as EditorView, lastState, scrollTop };
}

function makeStubServices(overrides: Partial<EditorViewServices> = {}): EditorViewServices {
  return {
    editorStatus: createEditorStatusStore(),
    tableCursor: createTableCursorStore(),
    lightbox: createLightboxStore(),
    renameSignal: createRenameSignalStore(),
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
    documentAuthority: new DocumentAuthority(),
    ...overrides,
  } as EditorViewServices;
}

function makeController(
  currentTab: ViewTabInfo | null,
  ioOverrides: Partial<NoteIO> = {},
  serviceOverrides: Partial<EditorViewServices> = {},
  leafId = "leaf-test",
  optionsOverrides: Partial<EditorControllerOptions> = {},
) {
  const io: NoteIO = {
    readFile: vi.fn().mockResolvedValue("disk content"),
    saveFile: vi.fn().mockResolvedValue(undefined),
    setStatus: vi.fn(),
    setSaveStatus: vi.fn(),
    onFetchLinks: vi.fn().mockResolvedValue([]),
    onFetchTags: vi.fn().mockResolvedValue([]),
    runQuery: vi.fn().mockResolvedValue({ columns: [], rows: [], total: 0 }),
    runTasksQuery: vi
      .fn()
      .mockResolvedValue({ columns: [], rows: [], total: 0 }),
    parseFrontmatter: () => null,
    ...ioOverrides,
  };
  const services = makeStubServices(serviceOverrides);
  const keybindingService = {
    registerAction: vi.fn(),
    unregisterAction: vi.fn(),
    setContext: vi.fn(),
  } as unknown as EditorControllerOptions["keybindingService"];

  const controller = new EditorController({
    leafId,
    io,
    services,
    keybindingService,
    currentTab,
    setContextMenuState: () => {},
    onStatus: io.setStatus,
    ...optionsOverrides,
  });
  return { controller, io, services };
}

/** Split panes share one authority, exactly as the app runtime does. */
const documentAuthority = new DocumentAuthority();

const tabA: ViewTabInfo = {
  id: "tab-a",
  path: "/v/a.md",
  title: "a",
  line: 2,
  historyIndex: 0,
};
const tabB: ViewTabInfo = { id: "tab-b", path: "/v/b.md", title: "b" };
const tabC: ViewTabInfo = { id: "tab-c", path: "/v/c.md", title: "c" };

const tick = () => new Promise((r) => setTimeout(r, 1));

describe("EditorController", () => {
  it("switches a real view to reading mode with one fold-settings compartment", async () => {
    const { controller } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    expect(() => controller.setMode("reading")).not.toThrow();
    expect(view.state.facet(renderModeFacet)).toBe("reading");
    expect(view.state.facet(foldSettingsFacet).foldHeading).toBe(
      DEFAULT_EDITOR_SETTINGS.foldHeading,
    );
    expect(view.state.facet(foldSettingsFacet).foldIndent).toBe(
      DEFAULT_EDITOR_SETTINGS.foldIndent,
    );

    controller.destroy();
    parent.remove();
  });

  it("reconfigures a real view when settings sync to line numbers on", async () => {
    let settings = { ...DEFAULT_EDITOR_SETTINGS, showLineNumbers: false };
    const viewTab: ViewTabInfo = {
      id: "view-settings",
      path: "view://settings",
      title: "settings",
    };
    const { controller } = makeController(
      viewTab,
      {},
      {
        getEditorSettings: () => settings,
      },
    );
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const state = await controller.prepareInitialState(viewTab);
    const view = new EditorView({ state: state!, parent });
    controller.setView(view);
    expect(view.dom.querySelector(".cm-lineNumbers")).toBeNull();

    settings = { ...settings, showLineNumbers: true };
    controller.syncEditorSettings();
    expect(view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();

    view.destroy();
    parent.remove();
  });

  it("applies settings pushed through the subscription", async () => {
    let push: ((settings: EditorSettings) => void) | undefined;
    const viewTab: ViewTabInfo = {
      id: "view-settings-sub",
      path: "view://settings-sub",
      title: "settings-sub",
    };
    const { controller } = makeController(
      viewTab,
      {},
      {
        getEditorSettings: () => ({ ...DEFAULT_EDITOR_SETTINGS }),
        onEditorSettingsChanged: (cb) => {
          push = cb;
          return () => {};
        },
      },
    );
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const state = await controller.prepareInitialState(viewTab);
    const view = new EditorView({ state: state!, parent });
    controller.setView(view);
    expect(view.dom.querySelector(".cm-lineNumbers")).toBeNull();

    push?.({ ...DEFAULT_EDITOR_SETTINGS, showLineNumbers: true });
    expect(view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();

    view.destroy();
    parent.remove();
  });

  it("reveals an opened note's subpath at the canonical range", async () => {
    const doc = "# Alpha\n## Beta\nbody\n";
    vi.mocked(resolveSubpathSync).mockImplementation((text, subpath) =>
      subpath === "#beta"
        ? {
            kind: "heading",
            from: text.indexOf("## Beta"),
            to: text.length,
            label: "Beta",
            dedent: 0,
            marker: null,
            text: "",
          }
        : null,
    );
    const tab: ViewTabInfo = {
      id: "tab-subpath",
      path: "/v/subpath.md",
      title: "subpath",
      subpath: "#beta",
    };
    const { controller } = makeController(tab, {
      readFile: vi.fn().mockResolvedValue(doc),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await vi.waitFor(() =>
      expect(controller.getAppliedDocPath()).toBe(tab.path),
    );
    // The reveal re-asserts after render settles.
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(view.state.selection.main.head).toBe(doc.indexOf("## Beta"));
    expect(view.state.field(subpathFlashField).size).toBeGreaterThan(0);
    controller.destroy();
    parent.remove();
  });

  it("reads another pane's unsaved text for subpath suggestions", async () => {
    editorControllerRegistry.clear();
    const targetPath = "/v/target.md";
    vi.mocked(scanNoteOutlineSync).mockImplementation((text) => ({
      headings: text.includes("Live Heading")
        ? [{ text: "Live Heading", level: 2, line: 2 }]
        : [{ text: "Disk Heading", level: 1, line: 1 }],
      blocks: [],
    }));

    const { controller: host } = makeController(
      tabA,
      { readFile: vi.fn().mockResolvedValue("[[Target#") },
      {
        findLinkTarget: () => ({
          type: "note",
          path: targetPath,
          name: "Target",
        }),
      },
      "leaf-host",
    );
    const hostParent = document.createElement("div");
    document.body.appendChild(hostParent);
    const hostView = new EditorView({ parent: hostParent });
    host.setView(hostView);
    editorControllerRegistry.register("leaf-host", host);
    await vi.waitFor(() => expect(host.getAppliedDocPath()).toBe(tabA.path));

    const targetTab: ViewTabInfo = { ...tabB, path: targetPath, title: "target" };
    const { controller: target } = makeController(
      targetTab,
      { readFile: vi.fn().mockResolvedValue("# Disk Heading\n") },
      {},
      "leaf-target",
    );
    const targetParent = document.createElement("div");
    document.body.appendChild(targetParent);
    const targetView = new EditorView({ parent: targetParent });
    target.setView(targetView);
    editorControllerRegistry.register("leaf-target", target);
    await vi.waitFor(() =>
      expect(target.getAppliedDocPath()).toBe(targetPath),
    );

    targetView.dispatch({
      changes: {
        from: targetView.state.doc.length,
        insert: "## Live Heading\n",
      },
      userEvent: "input.type",
    });

    hostView.dispatch({ selection: { anchor: hostView.state.doc.length } });
    startCompletion(hostView);
    await vi.waitFor(() =>
      expect(
        currentCompletions(hostView.state).map((completion) => completion.label),
      ).toContain("#Live Heading"),
    );
    expect(
      currentCompletions(hostView.state).map((completion) => completion.label),
    ).not.toContain("#Disk Heading");

    host.destroy();
    target.destroy();
    hostParent.remove();
    targetParent.remove();
    editorControllerRegistry.clear();
    vi.mocked(scanNoteOutlineSync).mockReturnValue({
      headings: [],
      blocks: [],
    });
  });

  it("falls back to disk text for subpath suggestions with no live pane", async () => {
    editorControllerRegistry.clear();
    const targetPath = "/v/target.md";
    vi.mocked(scanNoteOutlineSync).mockImplementation((text) => ({
      headings: [{ text: text.includes("Disk") ? "Disk Heading" : "Live Heading", level: 1, line: 1 }],
      blocks: [],
    }));
    const { controller } = makeController(
      tabA,
      {
        readFile: vi.fn(async (path: string) =>
          path === targetPath ? "# Disk Heading\n" : "[[Target#",
        ),
      },
      {
        findLinkTarget: () => ({
          type: "note",
          path: targetPath,
          name: "Target",
        }),
      },
    );
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await vi.waitFor(() =>
      expect(controller.getAppliedDocPath()).toBe(tabA.path),
    );

    view.dispatch({ selection: { anchor: view.state.doc.length } });
    startCompletion(view);
    await vi.waitFor(() =>
      expect(
        currentCompletions(view.state).map((completion) => completion.label),
      ).toContain("#Disk Heading"),
    );

    controller.destroy();
    parent.remove();
    editorControllerRegistry.clear();
    vi.mocked(scanNoteOutlineSync).mockReturnValue({
      headings: [],
      blocks: [],
    });
  });

  it("reconfigures every cached tab state when editor settings change", async () => {
    let push: ((settings: EditorSettings) => void) | undefined;
    const { controller } = makeController(
      tabA,
      {},
      {
        getEditorSettings: () => ({ ...DEFAULT_EDITOR_SETTINGS }),
        onEditorSettingsChanged: (cb) => {
          push = cb;
          return () => {};
        },
      },
    );
    const { view, lastState } = makeFakeView();

    controller.setView(view);
    await tick();
    expect(lastState.current.tabSize).toBe(2);

    controller.setCurrentTab(tabB);
    await controller.showTab(tabB);
    controller.setCurrentTab(tabA);
    await controller.showTab(tabA);

    push?.({ ...DEFAULT_EDITOR_SETTINGS, tabSize: "4" });

    // Cached states are updated in place, so switching away and back must
    // surface the new tab size without recreating the state.
    controller.setCurrentTab(tabB);
    await controller.showTab(tabB);
    controller.setCurrentTab(tabA);
    await controller.showTab(tabA);
    expect(lastState.current.tabSize).toBe(4);
  });

  it("creates new tab states with the latest fold settings", async () => {
    let push: ((settings: EditorSettings) => void) | undefined;
    const { controller } = makeController(
      tabA,
      {},
      {
        getEditorSettings: () => ({ ...DEFAULT_EDITOR_SETTINGS }),
        onEditorSettingsChanged: (cb) => {
          push = cb;
          return () => {};
        },
      },
    );
    const { view, lastState } = makeFakeView();

    controller.setView(view);
    await tick();
    expect(lastState.current.facet(foldSettingsFacet).foldHeading).toBe(true);

    push?.({ ...DEFAULT_EDITOR_SETTINGS, foldHeading: false });
    controller.setCurrentTab(tabC);
    await controller.showTab(tabC);

    // `this.extensions` reflects the pushed settings, not construction-time ones.
    expect(lastState.current.facet(foldSettingsFacet).foldHeading).toBe(false);
  });

  it("flushes a pending fold save to the outgoing tab through ViewStateRegistry", async () => {
    const viewStates = new ViewStateRegistry();
    const scheduleWorkspaceSave = vi.fn();
    const { controller } = makeController(
      tabA,
      { readFile: vi.fn().mockResolvedValue("# Heading\n\nbody") },
      { viewStates, scheduleWorkspaceSave },
    );
    const reg = viewStates.register(tabA.id, {
      getViewState: () => controller.captureCurrentViewState(),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    view.dispatch({
      effects: foldEffect.of({
        from: view.state.doc.line(1).to,
        to: view.state.doc.line(3).to,
      }),
    });
    expect(viewStates.pendingSize).toBe(0);

    controller.setCurrentTab(tabB);
    expect(viewStates.getPendingFileState(tabA.path)).toEqual(
      expect.objectContaining({
        folds: expect.objectContaining({ folds: expect.any(Array) }),
      }),
    );
    expect(scheduleWorkspaceSave).toHaveBeenCalledTimes(1);

    reg.dispose();
    expect(viewStates.size).toBe(0);
    view.destroy();
    parent.remove();
  });

  it("harvests outgoing path on same-leaf switch and rekeys pending state on rename without stale old path", async () => {
    const viewStates = new ViewStateRegistry();
    const scheduleWorkspaceSave = vi.fn();
    const firstTab: ViewTabInfo = { ...tabA, docEpoch: 1 };
    const renamedTab: ViewTabInfo = {
      id: tabA.id,
      path: "renamed-a.md",
      title: "renamed-a",
      viewType: "markdown",
      docEpoch: 1,
    };
    const navigatedTab: ViewTabInfo = {
      id: tabA.id,
      path: "b.md",
      title: "b",
      viewType: "markdown",
      docEpoch: 2,
    };
    const { controller } = makeController(
      firstTab,
      { readFile: vi.fn().mockResolvedValue("# Heading\n\nbody") },
      { viewStates, scheduleWorkspaceSave },
    );
    const reg = viewStates.register(firstTab.id, {
      getViewState: () => controller.captureCurrentViewState(),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    viewStates.recordFileState(firstTab.path, {
      type: "markdown",
      scroll: { top: 88 },
    });
    controller.renameDoc(firstTab.path, renamedTab.path);
    controller.setCurrentTab(renamedTab);

    expect(viewStates.getPendingFileState(firstTab.path)).toBeUndefined();
    expect(viewStates.getPendingFileState(renamedTab.path)).toEqual({
      type: "markdown",
      scroll: { top: 88 },
    });

    controller.setCurrentTab(navigatedTab);
    expect(viewStates.getPendingFileState(renamedTab.path)).toEqual(
      expect.objectContaining({
        type: "markdown",
      }),
    );

    reg.dispose();
    view.destroy();
    parent.remove();
  });

  it("toggles source mode through the mode compartment", async () => {
    const { controller } = makeController(tabA);
    const { view, lastState } = makeFakeView();

    controller.setView(view);
    await tick();
    expect(lastState.current.facet(renderModeFacet)).toBe("live");

    controller.toggleSourceMode();
    expect(lastState.current.facet(renderModeFacet)).toBe("source");

    controller.toggleSourceMode();
    expect(lastState.current.facet(renderModeFacet)).toBe("live");
  });

  it("shows the active tab by reading disk into a fresh EditorState", async () => {
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();

    controller.setView(view);
    await tick();

    expect(io.readFile).toHaveBeenCalledWith(tabA.path);
    expect(controller.getView()).toBe(view);
    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("keeps memento folds on the first open of a note", async () => {
    const text = "# Heading\n\nbody\n\n# Next\n\nmore";
    const tab: ViewTabInfo = {
      ...tabA,
      viewState: {
        type: "markdown",
        version: 2,
        scroll: { top: 0, anchorLine: 1, anchorOffset: 0 },
        selection: { anchor: 0, head: 0 },
        folds: { lines: 7, folds: [{ from: 1, to: 3 }] },
        propertiesCollapsed: false,
      },
    };
    const { controller } = makeController(tab, {
      readFile: vi.fn().mockResolvedValue(text),
    });
    const { view, lastState } = makeFakeView();

    controller.setView(view);
    await tick();

    expect(foldedRanges(lastState.current).size).toBe(1);
  });

  it("applies the restored Properties collapse state to the first-open DOM", async () => {
    const text = "---\ntitle: x\n---\nbody";
    const tab: ViewTabInfo = {
      ...tabA,
      viewState: {
        type: "markdown",
        version: 2,
        scroll: { top: 0, anchorLine: 1, anchorOffset: 0 },
        selection: { anchor: 0, head: 0 },
        propertiesCollapsed: true,
      },
    };
    const { controller } = makeController(tab, {
      readFile: vi.fn().mockResolvedValue(text),
    });
    const { view } = makeFakeView();
    const root = document.createElement("div");
    root.className = "cm-frontmatter-properties";
    const header = document.createElement("div");
    header.className = "cm-frontmatter-properties-header";
    root.append(header);
    view.contentDOM.append(root);

    controller.setView(view);
    await tick();
    await tick();

    expect(root.classList.contains("is-collapsed")).toBe(true);
    expect(header.getAttribute("aria-expanded")).toBe("false");
  });

  it("clears a collapsed Properties block when switching to a tab without view state", async () => {
    const text = "---\ntitle: x\n---\nbody";
    const { controller } = makeController(tabA, {
      readFile: vi.fn().mockResolvedValue(text),
    });
    const { view } = makeFakeView();
    const root = document.createElement("div");
    root.className = "cm-frontmatter-properties";
    const header = document.createElement("div");
    header.className = "cm-frontmatter-properties-header";
    root.append(header);
    view.contentDOM.append(root);

    controller.setView(view);
    await tick();
    await tick();
    controller.setFrontmatterCollapsed(true);
    expect(root.classList.contains("is-collapsed")).toBe(true);

    controller.setCurrentTab(tabB);
    await controller.showTab(tabB);
    await tick();

    expect(root.classList.contains("is-collapsed")).toBe(false);
    expect(header.getAttribute("aria-expanded")).toBe("true");
  });

  it("does not seed Properties collapse from a tab with no view state", async () => {
    const text = "---\ntitle: x\n---\nbody";
    const noStateTab: ViewTabInfo = {
      id: "tab-properties-no-state",
      path: "/v/properties-no-state.md",
      title: "properties-no-state",
    };
    const { controller } = makeController(noStateTab, {
      readFile: vi.fn().mockResolvedValue(text),
    });
    const { view } = makeFakeView();
    const root = document.createElement("div");
    root.className = "cm-frontmatter-properties";
    const header = document.createElement("div");
    header.className = "cm-frontmatter-properties-header";
    root.append(header);
    view.contentDOM.append(root);

    controller.setView(view);
    await tick();
    await tick();
    expect(controller.captureCurrentViewState()?.propertiesCollapsed).toBe(false);

    const savedTab: ViewTabInfo = {
      ...noStateTab,
      viewState: {
        type: "markdown",
        version: 2,
        scroll: { top: 0, anchorLine: 1, anchorOffset: 0 },
        selection: { anchor: 0, head: 0 },
        propertiesCollapsed: true,
      },
    };
    controller.setCurrentTab(savedTab);
    await controller.showTab(savedTab);
    await tick();

    expect(root.classList.contains("is-collapsed")).toBe(true);
    expect(controller.captureCurrentViewState()?.propertiesCollapsed).toBe(true);
  });

  it("restores the cached state (no second disk read) for a previously-shown tab", async () => {
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick();

    io.readFile = vi.fn();
    await controller.showTab(tabA);
    expect(io.readFile).not.toHaveBeenCalled();
    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("does not apply a read that resolves after the tab switched away", async () => {
    // A is active and loaded. Start B's read, switch back to A BEFORE B's
    // read resolves — the view must stay on A (B's content is stale).
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick(); // A loads

    let resolveB!: (s: string) => void;
    io.readFile = vi.fn(() => new Promise<string>((res) => (resolveB = res)));

    controller.setCurrentTab(tabB);
    const pendingShow = controller.showTab(tabB);
    controller.setCurrentTab(tabA); // switch away before the read lands
    resolveB("b content");

    await pendingShow;
    await tick();

    expect(io.readFile).toHaveBeenCalledTimes(1);
    expect(lastState.current.doc.toString()).toBe("disk content"); // A shown
  });

  it("revealLine clamps the jump target to valid lines", async () => {
    const { controller } = makeController(tabA);
    const { view } = makeFakeView("l1\nl2\nl3");
    controller.setView(view);
    await tick();

    expect(() => controller.revealLine(2)).not.toThrow();
    expect(() => controller.revealLine(999)).not.toThrow();
    expect(() => controller.revealLine(-5)).not.toThrow();
  });

  it("converts a queued mention in a cached note and preserves the cursor", async () => {
    const sourceText = "First Basalt tail";
    const { controller } = makeController(tabB, {
      readFile: vi.fn(async (path: string) =>
        path === tabB.path ? sourceText : "another note",
      ),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    view.dispatch({ selection: { anchor: sourceText.indexOf("tail") + 2 } });
    controller.setCurrentTab(tabA);
    await controller.showTab(tabA);

    const linked = controller.linkMention(
      tabB.path,
      1,
      "Basalt",
      "Notes/Target",
    );
    controller.setCurrentTab(tabB);
    await controller.showTab(tabB);

    expect(await linked).toBe(true);
    const result = "First [[Notes/Target|Basalt]] tail";
    expect(view.state.doc.toString()).toBe(result);
    expect(view.state.selection.main.head).toBe(result.indexOf("tail") + 2);
    controller.destroy();
    parent.remove();
  });
  it("replaces exact column range when multiple identical mentions exist on the same line", async () => {
    const lineText = "First Target and Second Target tail";
    const { controller } = makeController(tabA, {
      readFile: vi.fn(async () => lineText),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    const secondTargetStart = lineText.lastIndexOf("Target");
    const secondTargetEnd = secondTargetStart + "Target".length;
    const linked = await controller.linkMention(
      tabA.path,
      1,
      "Target",
      "Notes/Target",
      secondTargetStart,
      secondTargetEnd,
    );

    expect(linked).toBe(true);
    expect(view.state.doc.toString()).toBe(
      "First Target and Second [[Notes/Target|Target]] tail",
    );
    controller.destroy();
    parent.remove();
  });

  it("falls back to the line search when stale columns no longer hold the mention", async () => {
    // The scan measured "hello Gamma world" at 6..11, but the doc moved on.
    const lineText = "hi there Gamma world";
    const { controller } = makeController(tabA, {
      readFile: vi.fn(async () => lineText),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    const linked = await controller.linkMention(
      tabA.path,
      1,
      "Gamma",
      "Notes/Gamma",
      6,
      11,
    );

    expect(linked).toBe(true);
    expect(view.state.doc.toString()).toBe(
      "hi there [[Notes/Gamma|Gamma]] world",
    );
    controller.destroy();
    parent.remove();
  });

  it("refuses a mention whose text is no longer on the line", async () => {
    const { controller } = makeController(tabA, {
      readFile: vi.fn(async () => "nothing here"),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    const linked = await controller.linkMention(
      tabA.path,
      1,
      "Gamma",
      "Notes/Gamma",
      0,
      5,
    );

    expect(linked).toBe(false);
    expect(view.state.doc.toString()).toBe("nothing here");
    controller.destroy();
    parent.remove();
  });

  it("saveTab on the ACTIVE tab writes the live doc and reports 'saving'", async () => {
    const { controller, io } = makeController(tabA);
    const { view } = makeFakeView();
    controller.setView(view);
    await tick(); // A lands in the cache
    io.setSaveStatus = vi.fn();

    await controller.saveTab(tabA.id);

    expect(io.saveFile).toHaveBeenCalledWith(tabA.path, "disk content");
    expect(io.setSaveStatus).toHaveBeenCalledWith("saving");
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
  });

  it("mirrors a backend lint correction into the live doc", async () => {
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();
    // Backend lint adjusted the doc on the way to disk.
    io.saveFile = vi.fn().mockResolvedValue("linted doc");

    await controller.saveTab(tabA.id);

    expect(io.saveFile).toHaveBeenCalledWith(tabA.path, "disk content");
    expect(view.state.doc.toString()).toBe("linted doc");
    controller.destroy();
    parent.remove();
  });

  it("does not mirror the correction when the doc changed during the save", async () => {
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();
    // One gate for every write: the authority re-runs the save when edits land
    // mid-flight, so each retry settles with the same linted bytes.
    let release!: () => void;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    io.saveFile = vi.fn(async (_path: string, content: string) => {
      await gate;
      // The authority retries when edits land mid-flight; lint each attempt
      // from its own bytes so a retry cannot resurrect an older document.
      return content.trimEnd();
    });

    const pending = controller.saveTab(tabA.id);
    // User types while the save is in flight — the linted text must not
    // clobber the newer doc.
    view.dispatch({ changes: { from: 0, insert: "Z" } });
    release();
    await pending;

    expect(view.state.doc.toString()).toBe("Zdisk content");
    controller.destroy();
    parent.remove();
  });

  it("opens folder links by revealing them", () => {
    const openNote = vi.fn();
    const revealFolder = vi.fn();
    const findLinkTarget = vi.fn(() => ({
      type: "folder" as const,
      path: "Projects/Active",
      name: "Active",
    }));
    openLinkedNote(
      "Projects/Active",
      { findLinkTarget, openNote, revealFolder },
      vi.fn(),
      "Projects/Overview.md",
    );
    expect(findLinkTarget).toHaveBeenCalledWith(
      "Projects/Active",
      "Projects/Overview.md",
    );
    expect(revealFolder).toHaveBeenCalledWith("Projects/Active");
    expect(openNote).not.toHaveBeenCalled();
  });

  it("opens a resolved note with the requested subpath and leaf mode", () => {
    const openNote = vi.fn();
    const findLinkTarget = vi.fn(() => ({
      type: "note" as const,
      path: "Projects/Active.md",
      name: "Active",
    }));
    openLinkedNote(
      "Active",
      { findLinkTarget, openNote, revealFolder: vi.fn() },
      vi.fn(),
      "Projects/Overview.md",
      { mode: "split", subpath: "Heading" },
    );
    expect(openNote).toHaveBeenCalledWith("Projects/Active.md", {
      mode: "split",
      subpath: "Heading",
    });
  });

  it("creates an unresolved link through the shared helper, preserving subpath and leaf mode", () => {
    const createNoteFromQuery = vi.fn(async () => true);
    const openNote = vi.fn();
    openLinkedNote(
      "Missing",
      {
        findLinkTarget: () => undefined,
        openNote,
        revealFolder: vi.fn(),
        createNoteFromQuery,
      },
      vi.fn(),
      "Projects/Overview.md",
      { mode: "tab", subpath: "Heading" },
    );
    expect(createNoteFromQuery).toHaveBeenCalledWith(
      "Missing",
      expect.objectContaining({
        sourcePath: "Projects/Overview.md",
        mode: "tab",
        subpath: "Heading",
      }),
    );
    expect(openNote).not.toHaveBeenCalled();
  });

  it("routes create rejections to the notice service", () => {
    const showNotice = vi.fn();
    const createNoteFromQuery = vi.fn(
      async (
        _name: string,
        options?: { notice?: (message: string) => void },
      ) => {
        options?.notice?.("Cannot create a note with an empty name");
        return false;
      },
    );
    openLinkedNote(
      "..",
      {
        findLinkTarget: () => undefined,
        openNote: vi.fn(),
        revealFolder: vi.fn(),
        showNotice,
        createNoteFromQuery,
      },
      vi.fn(),
    );
    expect(showNotice).toHaveBeenCalledWith(
      "Cannot create a note with an empty name",
    );
  });

  it("falls back to the status bar when creation is unavailable", () => {
    const setStatus = vi.fn();
    openLinkedNote(
      "Missing",
      {
        findLinkTarget: () => undefined,
        openNote: vi.fn(),
        revealFolder: vi.fn(),
      },
      setStatus,
    );
    expect(setStatus).toHaveBeenCalledWith(
      'Could not find linked note or folder: "Missing"',
    );
  });

  it("saveTab on a BACKGROUND tab uses the cached doc and no saving banner", async () => {
    const { controller, io } = makeController(tabA);
    const { view } = makeFakeView();
    controller.setView(view);
    await tick(); // A loads

    // B becomes active, loads, then the user switches back to A — B is now
    // a background tab with cached state.
    io.readFile = vi.fn().mockResolvedValue("b content");
    controller.setCurrentTab(tabB);
    await controller.showTab(tabB);
    controller.setCurrentTab(tabA);
    io.setSaveStatus = vi.fn();

    await controller.saveTab(tabB.id);

    expect(io.saveFile).toHaveBeenCalledWith(tabB.path, "b content");
    expect(io.setSaveStatus).not.toHaveBeenCalledWith("saving");
    expect(io.setSaveStatus).toHaveBeenCalledTimes(0);
  });
  it("history back renders the entry's document, never the tab's previous one", async () => {
    // A tab navigated A → B with a stable id; back to A arrives as the same id
    // with a minted docEpoch. The cache is keyed by DOCUMENT, so the repoint is
    // a lookup that either hits A or misses and re-reads — it can never serve
    // B's text under A's title (the reported desync).
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick(); // A ("disk content") cached

    const atB = {
      ...tabA,
      path: "/v/b.md",
      title: "b",
      historyIndex: 1,
      docEpoch: 1,
    };
    io.readFile = vi.fn().mockResolvedValue("b content");
    controller.setCurrentTab(atB);
    await controller.showTab(atB);
    expect(lastState.current.doc.toString()).toBe("b content");

    const backAtA = { ...tabA, historyIndex: 0, docEpoch: 2 };
    io.readFile = vi.fn().mockResolvedValue("disk content");
    controller.setCurrentTab(backAtA);
    await controller.showTab(backAtA);

    expect(lastState.current.doc.toString()).toBe("disk content");
    // A was still cached: the hit is the CORRECT document.
    expect(io.readFile).not.toHaveBeenCalled();
  });

  it("history back re-reads when the target document was evicted", async () => {
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick();

    const atB = {
      ...tabA,
      path: "/v/b.md",
      title: "b",
      historyIndex: 1,
      docEpoch: 1,
    };
    io.readFile = vi.fn().mockResolvedValue("b content");
    controller.setCurrentTab(atB);
    await controller.showTab(atB);

    controller.discardDocument("/v/a.md");
    io.readFile = vi.fn().mockResolvedValue("disk content");
    const backAtA = { ...tabA, historyIndex: 0, docEpoch: 2 };
    controller.setCurrentTab(backAtA);
    await controller.showTab(backAtA);

    expect(io.readFile).toHaveBeenCalledWith(tabA.path);
    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("history back survives a prune running between the repoint and the show", async () => {
    // The store bumps `persistVersion` on navigateBack; onTabStructureChanged
    // fires synchronously from that bump and prunes BEFORE React re-renders.
    // Prune is keyed by document and can only drop what no tab names, so it
    // cannot invalidate or resurrect a cached document.
    const live = new Map<string, ViewTabInfo>();
    const { controller, io } = makeController(
      tabA,
      {},
      {
        getOpenTabIds: () => new Set(live.keys()),
        getOpenTabPaths: () => new Set([...live.values()].map((t) => t.path)),
        getTabInfo: (id) => live.get(id) ?? null,
      },
    );
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick();
    expect(lastState.current.doc.toString()).toBe("disk content");

    const atB = {
      ...tabA,
      path: "/v/b.md",
      title: "b",
      historyIndex: 1,
      docEpoch: 1,
    };
    live.set(atB.id, atB);
    io.readFile = vi.fn().mockResolvedValue("b content");
    controller.setCurrentTab(atB);
    await controller.showTab(atB);
    expect(lastState.current.doc.toString()).toBe("b content");

    const backAtA = { ...tabA, historyIndex: 0, docEpoch: 2 };
    live.set(backAtA.id, backAtA);
    controller.prune();

    io.readFile = vi.fn().mockResolvedValue("stale disk content");
    controller.setCurrentTab(backAtA);
    await controller.showTab(backAtA);

    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("a late read for the previous document cannot clobber the current one", async () => {
    let resolveB: (text: string) => void = () => {};
    const { controller, io } = makeController(tabA);
    io.readFile = vi.fn((path: string) =>
      path === "/v/b.md"
        ? new Promise<string>((resolve) => {
            resolveB = resolve;
          })
        : Promise.resolve("disk content"),
    );
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick();

    const atB = {
      ...tabA,
      path: "/v/b.md",
      title: "b",
      docEpoch: 1,
    };
    controller.setCurrentTab(atB);
    const pendingB = controller.showTab(atB); // B's read stays in flight

    const backAtA = { ...tabA, docEpoch: 2 };
    controller.setCurrentTab(backAtA);
    await controller.showTab(backAtA);
    expect(lastState.current.doc.toString()).toBe("disk content");

    resolveB("b content");
    await pendingB;

    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("a save for the incoming document never reads the outgoing document's view state", async () => {
    // Between the repoint and the async swap the store already names B while
    // the view still renders A. Reading `view.state` for B would write A's
    // text over B's file.
    const { controller, io } = makeController(tabA);
    const { view } = makeFakeView();
    controller.setView(view);
    await tick();
    io.saveFile = vi.fn().mockResolvedValue(undefined);

    let resolveB: (text: string) => void = () => {};
    io.readFile = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveB = resolve;
        }),
    );
    const atB = { ...tabA, path: "/v/b.md", title: "b", docEpoch: 1 };
    controller.setCurrentTab(atB);
    const pendingShow = controller.showTab(atB); // B's read stays in flight

    await controller.executeSave(atB.path);
    // Nothing may be written: B has no cached content yet and the live view is
    // still A's document.
    expect(io.saveFile).not.toHaveBeenCalled();

    resolveB("b content");
    await pendingShow;

    await controller.executeSave(atB.path);
    expect(io.saveFile).toHaveBeenCalledWith(atB.path, "b content");
  });

  it("a pending autosave cannot outlive the repoint and re-save the incoming doc", async () => {
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    try {
      controller.setView(view);
      await tick();
      vi.useFakeTimers();
      io.saveFile = vi.fn().mockResolvedValue(undefined);
      view.dispatch({ changes: { from: 0, insert: "x" } });

      const atB = { ...tabA, path: "/v/b.md", title: "b", docEpoch: 1 };
      io.readFile = vi.fn().mockResolvedValue("b content");
      controller.setCurrentTab(atB);
      await controller.showTab(atB); // repoint completes; A was flushed on the way

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      // A was written once, on the swap; the dead timer must not write again —
      // and above all never at B's path.
      expect(io.saveFile).toHaveBeenCalledTimes(1);
      expect(io.saveFile).toHaveBeenCalledWith(tabA.path, "xdisk content");
    } finally {
      vi.useRealTimers();
      controller.destroy();
      parent.remove();
    }
  });

  it("two tabs on one document share the cached document, so neither goes stale", async () => {
    // A split + moveTabToPane clone gives one pane two tabs naming one file
    // under different ids. Per-tab caches kept two divergent states: editing
    // in one left the other showing the pre-edit text on activation.
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    view.dispatch({ changes: { from: 0, insert: "EDIT " } });

    const clone = { ...tabA, id: "tab:clone-1" };
    io.readFile = vi.fn().mockResolvedValue("disk content");
    controller.setCurrentTab(clone);
    await controller.showTab(clone);

    expect(io.readFile).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe("EDIT disk content");

    controller.destroy();
    parent.remove();
  });

  it("two tabs on one document keep the live folds and Properties state", async () => {
    // A sibling tab's memento is a snapshot from before the other tab's
    // action; activating it used to rewind the shared per-document state.
    const stale = {
      type: "markdown",
      version: 2,
      scroll: 0,
      selection: { anchor: 0, head: 0 },
      folds: null,
      propertiesCollapsed: false,
    };
    const clone = {
      ...tabA,
      id: "tab:clone-stale",
      line: 0,
      viewState: stale,
    };
    const { controller, io } = makeController(tabA);
    io.readFile = vi.fn().mockResolvedValue("# Heading\n\nbody");
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();

    view.dispatch({ effects: foldEffect.of({ from: 9, to: 15 }) });
    controller.setFrontmatterCollapsed(true);
    expect(foldedRanges(view.state).size).toBe(1);

    controller.setCurrentTab(clone);
    await controller.showTab(clone);

    expect(foldedRanges(view.state).size).toBe(1);
    expect(controller.captureCurrentViewState()?.propertiesCollapsed).toBe(
      true,
    );

    controller.destroy();
    parent.remove();
  });

  it("an external write invalidates the cached copy, but never a dirty one", async () => {
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    try {
      controller.setView(view);
      await tick();

      const atB = {
        ...tabA,
        id: "tab-b",
        path: "/v/b.md",
        title: "b",
      };
      io.readFile = vi.fn().mockResolvedValue("b content");
      controller.setCurrentTab(atB);
      await controller.showTab(atB);
      controller.setCurrentTab(tabA);
      await controller.showTab(tabA);

      // Clean cached copy: dropped, so activation re-reads the file.
      controller.invalidateDocumentPath("/v/b.md");
      io.readFile = vi.fn().mockResolvedValue("b v2");
      controller.setCurrentTab(atB);
      await controller.showTab(atB);
      expect(io.readFile).toHaveBeenCalledWith("/v/b.md");
      expect(view.state.doc.toString()).toBe("b v2");

      // Dirty copy: kept — the conflict banner owns that decision, and silently
      // dropping it would lose the user's edits.
      view.dispatch({ changes: { from: 0, insert: "!" } });
      io.saveFile = vi.fn(() => new Promise<never>(() => {}));
      controller.setCurrentTab(tabA);
      await controller.showTab(tabA);
      controller.invalidateDocumentPath("/v/b.md");
      io.readFile = vi.fn().mockResolvedValue("b v3");
      controller.setCurrentTab(atB);
      await controller.showTab(atB);
      expect(io.readFile).not.toHaveBeenCalled();
      expect(view.state.doc.toString()).toBe("!b v2");
    } finally {
      controller.destroy();
      parent.remove();
    }
  });

  it("rename repoint (path change, same docEpoch) keeps the cached doc hot", async () => {
    // The repoint seam changes a renamed note's path in place WITHOUT minting a
    // new docEpoch — the cache must survive so undo/scroll/dirty persist.
    const { controller, io } = makeController(tabA);
    const { view, lastState } = makeFakeView();
    controller.setView(view);
    await tick();

    io.readFile = vi.fn();
    const renamed = {
      ...tabA,
      path: "/v/a-renamed.md",
      title: "a-renamed",
      historyIndex: 0,
    };
    controller.setCurrentTab(renamed);
    await controller.showTab(renamed);

    expect(io.readFile).not.toHaveBeenCalled();
    expect(lastState.current.doc.toString()).toBe("disk content");
  });

  it("guards setSaveStatus so subsequent edits do not re-dispatch", async () => {
    const { controller, io } = makeController(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      parent,
    });
    controller.setView(view);
    await tick();

    expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");

    // First edit transitions to dirty
    view.dispatch({
      changes: { from: 0, insert: "x" },
    });
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("unsaved");

    // Second edit while already dirty does NOT call setSaveStatus again
    view.dispatch({
      changes: { from: 1, insert: "y" },
    });
    expect(io.setSaveStatus).toHaveBeenCalledTimes(2); // once "saved" on open, once "unsaved" on first edit

    controller.destroy();
    parent.remove();
  });

  it("undoing back to the exact saved bytes clears dirty and skips the write", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = makeController(tabA, {
        readFile: vi.fn().mockResolvedValue("hello world"),
        saveFile: vi.fn().mockResolvedValue("hello world"),
      });
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = new EditorView({ parent });
      controller.setView(view);
      await vi.runAllTimersAsync();

      expect(controller.getDirtyDocPaths()).toEqual([]);

      view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);

      // Undo reproduces the loaded (saved) bytes exactly: dirty clears
      // and the pending autosave is cancelled.
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("hello world");
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(io.saveFile).not.toHaveBeenCalled();

      controller.destroy();
      parent.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("consumes the bundle saved-text fingerprint and falls back to the JS fingerprint only when absent", async () => {
    vi.useFakeTimers();
    try {
      const provided = makeController(tabA, {
        readFileWithRev: vi.fn().mockResolvedValue({
          content: "hello world",
          rev: "r-fp",
          fingerprint: "11:custom:custom",
        }),
      });
      const parentA = document.createElement("div");
      document.body.appendChild(parentA);
      const viewA = new EditorView({ parent: parentA });
      provided.controller.setView(viewA);
      await vi.runAllTimersAsync();
      expect(provided.controller.getSavedFingerprint(tabA.path)).toBe(
        "11:custom:custom",
      );
      provided.controller.destroy();
      parentA.remove();

      const fallback = makeController(tabA, {
        readFileWithRev: vi.fn().mockResolvedValue({
          content: "hello world",
          rev: "r-js",
        }),
      });
      const parentB = document.createElement("div");
      document.body.appendChild(parentB);
      const viewB = new EditorView({ parent: parentB });
      fallback.controller.setView(viewB);
      await vi.runAllTimersAsync();
      expect(fallback.controller.getSavedFingerprint(tabA.path)).toBe(
        savedTextFingerprint("hello world"),
      );
      fallback.controller.destroy();
      parentB.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("plain edits keep the document dirty without an immediate write", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = makeController(tabA, {
        readFile: vi.fn().mockResolvedValue("hello world"),
        saveFile: vi.fn().mockResolvedValue("hello world"),
      });
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = new EditorView({ parent });
      controller.setView(view);
      await vi.runAllTimersAsync();

      // First edit (clean -> dirty) and a further plain edit while dirty:
      // neither may write or clear the dirty state.
      view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);
      view.dispatch({ changes: { from: 1, insert: "y" } });
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);
      expect(io.saveFile).not.toHaveBeenCalled();

      controller.destroy();
      parent.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("editing back to the exact saved bytes clears dirty and skips the write", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = makeController(tabA, {
        readFile: vi.fn().mockResolvedValue("hello world"),
        saveFile: vi.fn().mockResolvedValue("hello world"),
      });
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = new EditorView({ parent });
      controller.setView(view);
      await vi.runAllTimersAsync();

      view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);

      // Manual edit-back (not undo) to the saved bytes: dirty clears.
      view.dispatch({ changes: { from: 0, to: 1, insert: "" } });
      expect(view.state.doc.toString()).toBe("hello world");
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(io.saveFile).not.toHaveBeenCalled();

      controller.destroy();
      parent.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("re-marks a document dirty when undo-to-saved lands while its save resolves with other bytes", async () => {
    vi.useFakeTimers();
    try {
      editorControllerRegistry.clear();
      let resolveSave: (written: string) => void = () => {};
      const { controller, io } = makeController(tabA, {
        readFile: vi.fn().mockResolvedValue("hello world"),
        saveFile: vi.fn().mockImplementation(
          () =>
            new Promise<string>((resolve) => {
              resolveSave = resolve;
            }),
        ),
      });
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = new EditorView({ parent });
      controller.setView(view);
      await vi.runAllTimersAsync();

      view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(io.saveFile).toHaveBeenCalledTimes(1);

      // Undo to the exact saved bytes while the write is in flight: dirty
      // clears against the pre-write fingerprint.
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("hello world");
      expect(controller.getDirtyDocPaths()).toEqual([]);

      // Disk ends up holding other bytes than the document now shows, so
      // the document is dirty again and quit cannot close over the gap.
      resolveSave("xhello world linted");
      await vi.runAllTimersAsync();

      expect(view.state.doc.toString()).toBe("hello world");
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);

      controller.destroy();
      parent.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("publishes selection stats to the focused editor status store", async () => {
    vi.useFakeTimers();
    try {
      const { controller, services } = makeController(
        tabA,
        {
          readFile: vi.fn().mockResolvedValue("hello world"),
        },
        {
          isActiveEditorLeaf: (leafId) => leafId === "leaf-test",
        },
      );
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = new EditorView({ doc: "hello world", parent });
      controller.setView(view);
      await vi.runAllTimersAsync();

      view.dispatch({ selection: { anchor: 0, head: 11 } });
      vi.advanceTimersByTime(300);

      expect(services.editorStatus?.getState().selectionStats).toEqual({
        words: 2,
        characters: 11,
      });

      view.dispatch({ selection: { anchor: 3 } });
      vi.advanceTimersByTime(300);

      expect(services.editorStatus?.getState().selectionStats).toBeNull();

      controller.destroy();
      parent.remove();
    } finally {
      vi.useRealTimers();
    }
  });
  it("reloadTabContent re-reads disk and updates active view without destroying state", async () => {
    const { controller, io } = makeController(tabA, {
      readFile: vi.fn().mockResolvedValue("updated task line"),
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ doc: "initial line", parent });
    controller.setView(view);

    controller.reloadTabContent(tabA.path);
    await tick();

    expect(io.readFile).toHaveBeenCalledWith(tabA.path);
    expect(view.state.doc.toString()).toBe("updated task line");
    expect(io.setSaveStatus).toHaveBeenCalledWith("saved");

    controller.destroy();
    parent.remove();
  });

  it("toggleTask delegates to view services onToggleTask", async () => {
    const onToggleTask = vi.fn().mockResolvedValue("in_progress");
    const { controller } = makeController(tabA, {}, { onToggleTask });

    const result = await controller.toggleTask(tabA.path, 10);
    expect(onToggleTask).toHaveBeenCalledWith(tabA.path, 10);
    expect(result).toBe("in_progress");
  });
});

function makeCasPane(
  leafId: string,
  tab: ViewTabInfo,
  ioOverrides: Partial<NoteIO> = {},
  onConflictChange = vi.fn<(conflict: boolean) => void>(),
) {
  const { controller, io, services } = makeController(
    tab,
    {
      readFileWithRev: vi.fn().mockResolvedValue({ content: "disk v1", rev: "rev-1" }),
      saveFileWithRev: vi.fn().mockImplementation(async (_p, c) => ({
        content: c,
        rev: `rev:${c}`,
      })),
      saveConflictCopy: vi.fn().mockImplementation(async (p) => ({
        path: p.replace(/\.md$/, " conflict.md"),
        name: "a conflict.md",
        rev: "rev-conflict-copy",
      })),
      ...ioOverrides,
    },
    { documentAuthority },
  );
  const casController = new EditorController({
    leafId,
    io,
    services,
    keybindingService: {
      registerAction: vi.fn(),
      unregisterAction: vi.fn(),
      setContext: vi.fn(),
    } as unknown as EditorControllerOptions["keybindingService"],
    currentTab: tab,
    setContextMenuState: () => {},
    onStatus: io.setStatus,
    onConflictChange,
  });
  controller.destroy();
  editorControllerRegistry.register(leafId, casController);

  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ parent });
  casController.setView(view);
  return { controller: casController, io, view, parent, onConflictChange, services };
}

describe("EditorController per-note CAS and conflict actions", () => {
  it("opens with rev, passes expectedRev on save, and updates rev for subsequent saves", async () => {
    editorControllerRegistry.clear();
    const { controller, io, view, parent } = makeCasPane("pane-cas-1", tabA);
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));
      expect(io.readFileWithRev).toHaveBeenCalledWith(tabA.path);
      expect(controller.getBaselineRev(tabA.path)).toBe("rev-1");

      view.dispatch({ changes: { from: view.state.doc.length, insert: " + edit1" } });
      await controller.saveTab(tabA.id);
      expect(io.saveFileWithRev).toHaveBeenNthCalledWith(1, tabA.path, "disk v1 + edit1", {
        expectedRev: "rev-1",
        force: false,
      });
      expect(controller.getBaselineRev(tabA.path)).toBe("rev:disk v1 + edit1");
      expect(controller.isDirty(tabA.id)).toBe(false);

      view.dispatch({ changes: { from: view.state.doc.length, insert: " + edit2" } });
      await controller.saveTab(tabA.id);
      expect(io.saveFileWithRev).toHaveBeenNthCalledWith(
        2,
        tabA.path,
        "disk v1 + edit1 + edit2",
        { expectedRev: "rev:disk v1 + edit1", force: false },
      );
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("maintains post-lint rev continuity and marks tab clean after lint mirror-back", async () => {
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockResolvedValueOnce({ content: "disk v1 linted", rev: "rev-linted" })
      .mockResolvedValueOnce({ content: "disk v1 linted + more", rev: "rev-next" });
    const { controller, io, view, parent } = makeCasPane("pane-cas-2", tabA, { saveFileWithRev });
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));

      view.dispatch({ changes: { from: view.state.doc.length, insert: "   " } });
      await controller.saveTab(tabA.id);

      expect(view.state.doc.toString()).toBe("disk v1 linted");
      expect(controller.isDirty(tabA.id)).toBe(false);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
      expect(controller.getBaselineRev(tabA.path)).toBe("rev-linted");

      view.dispatch({ changes: { from: view.state.doc.length, insert: " + more" } });
      await controller.saveTab(tabA.id);
      expect(saveFileWithRev).toHaveBeenNthCalledWith(
        2,
        tabA.path,
        "disk v1 linted + more",
        { expectedRev: "rev-linted", force: false },
      );
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("surfaces conflict on coded conflict without losing unsaved edits or CM6 undo history, then resolves via Keep mine", async () => {
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({ content: "disk v1 mine", rev: "rev-forced" })
      .mockResolvedValueOnce({ content: "disk v1", rev: "rev-after-undo" });
    const { controller, io, view, parent, onConflictChange } = makeCasPane("pane-cas-3", tabA, {
      saveFileWithRev,
    });
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));

      view.dispatch({ changes: { from: view.state.doc.length, insert: " mine" } });
      await controller.saveTab(tabA.id);

      expect(onConflictChange).toHaveBeenLastCalledWith(true);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("conflict");
      expect(controller.hasConflict(tabA.path)).toBe(true);
      expect(controller.isDirty(tabA.id)).toBe(true);
      expect(view.state.doc.toString()).toBe("disk v1 mine");

      await controller.keepMine(tabA.id);
      expect(saveFileWithRev).toHaveBeenNthCalledWith(2, tabA.path, "disk v1 mine", {
        expectedRev: "rev-1",
        force: true,
      });
      expect(onConflictChange).toHaveBeenLastCalledWith(false);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
      expect(controller.hasConflict(tabA.path)).toBe(false);
      expect(controller.getBaselineRev(tabA.path)).toBe("rev-forced");

      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("disk v1");
      await controller.saveTab(tabA.id);
      expect(saveFileWithRev).toHaveBeenNthCalledWith(3, tabA.path, "disk v1", {
        expectedRev: "rev-forced",
        force: false,
      });
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("resolves conflict via Discard by reloading disk content and rev", async () => {
    editorControllerRegistry.clear();
    const readFileWithRev = vi
      .fn()
      .mockResolvedValueOnce({ content: "disk v1", rev: "rev-1" })
      .mockResolvedValueOnce({ content: "external v2", rev: "rev-ext-2" });
    const saveFileWithRev = vi
      .fn()
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({ content: "external v2 + new", rev: "rev-3" });
    const { controller, io, view, parent, onConflictChange } = makeCasPane("pane-cas-4", tabA, {
      readFileWithRev,
      saveFileWithRev,
    });
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));

      view.dispatch({ changes: { from: view.state.doc.length, insert: " local" } });
      await controller.saveTab(tabA.id);
      expect(controller.hasConflict(tabA.path)).toBe(true);

      await controller.reloadActiveFromDisk();
      expect(view.state.doc.toString()).toBe("external v2");
      expect(controller.getBaselineRev(tabA.path)).toBe("rev-ext-2");
      expect(controller.hasConflict(tabA.path)).toBe(false);
      expect(controller.isDirty(tabA.id)).toBe(false);
      expect(onConflictChange).toHaveBeenLastCalledWith(false);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");

      view.dispatch({ changes: { from: view.state.doc.length, insert: " + new" } });
      await controller.saveTab(tabA.id);
      expect(saveFileWithRev).toHaveBeenNthCalledWith(2, tabA.path, "external v2 + new", {
        expectedRev: "rev-ext-2",
        force: false,
      });
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("resolves conflict via Save conflict copy without clobbering disk, baseline rev, or CM6 undo history", async () => {
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockRejectedValueOnce(conflictError());
    const saveConflictCopy = vi.fn().mockResolvedValue({
      path: "/v/a conflict.md",
      name: "a conflict.md",
      rev: "rev-copy",
    });
    const { controller, io, view, parent, onConflictChange } = makeCasPane("pane-cas-5", tabA, {
      saveFileWithRev,
      saveConflictCopy,
    });
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));

      view.dispatch({ changes: { from: view.state.doc.length, insert: " draft" } });
      await controller.saveTab(tabA.id);
      expect(controller.hasConflict(tabA.path)).toBe(true);

      const saved = await controller.saveConflictCopy(tabA.id);
      expect(saved).toEqual({
        path: "/v/a conflict.md",
        name: "a conflict.md",
        rev: "rev-copy",
      });
      expect(saveConflictCopy).toHaveBeenCalledWith(tabA.path, "disk v1 draft");
      expect(saveFileWithRev).toHaveBeenCalledTimes(1);
      expect(onConflictChange).toHaveBeenLastCalledWith(false);
      expect(controller.hasConflict(tabA.path)).toBe(false);
      // Saving a conflict copy leaves the open file unchanged on disk, so the
      // authority lease accurately remains dirty until saved or reloaded.
      expect(controller.isDirty(tabA.id)).toBe(true);
      expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
      expect(io.setStatus).toHaveBeenLastCalledWith("Saved conflict copy: a conflict.md");
      expect(controller.getBaselineRev(tabA.path)).toBe("rev-1");
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("disk v1");
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("shares baseline rev and conflict resolution across split panes for the same note", async () => {
    editorControllerRegistry.clear();
    const readFileWithRev = vi
      .fn()
      .mockResolvedValueOnce({ content: "disk v1", rev: "rev-1" })
      .mockResolvedValue({ content: "disk v1 p1", rev: "rev-p1-forced" });
    const saveFileWithRev = vi
      .fn()
      .mockRejectedValueOnce(conflictError())
      .mockResolvedValueOnce({ content: "disk v1 p1", rev: "rev-p1-forced" });
    const pane1 = makeCasPane("pane-cas-sync-1", tabA, {
      readFileWithRev,
      saveFileWithRev,
    });
    let pane2: ReturnType<typeof makeCasPane> | null = null;
    try {
      await vi.waitFor(() => expect(pane1.controller.getAppliedDocPath()).toBe(tabA.path));
      pane1.view.dispatch({ changes: { from: pane1.view.state.doc.length, insert: " p1" } });

      const pane2Tab: ViewTabInfo = { id: "tab-a-2", path: tabA.path, title: "a" };
      pane2 = makeCasPane("pane-cas-sync-2", pane2Tab, {
        readFileWithRev: pane1.io.readFileWithRev,
        saveFileWithRev,
      });
      await vi.waitFor(() => expect(pane2!.controller.getAppliedDocPath()).toBe(tabA.path));

      // Both panes mount one shared baseline: pane2 inherits pane1's rev
      // instead of resetting it from its own (skipped) read.
      expect(pane2.controller.getBaselineRev(tabA.path)).toBe("rev-1");
      expect(pane2.io.readFileWithRev).toHaveBeenCalledTimes(1);

      await pane1.controller.saveTab(tabA.id);
      expect(pane1.controller.hasConflict(tabA.path)).toBe(true);
      expect(pane2.controller.hasConflict(tabA.path)).toBe(true);
      expect(pane2.onConflictChange).toHaveBeenLastCalledWith(true);

      // Keep-mine advances the one baseline, but the sibling holding unsaved
      // edits stays conflicted (the authority does not silently clear a dirty
      // sibling) until it resolves by reloading the new disk bytes.
      await pane1.controller.keepMine(tabA.id);
      expect(pane2.controller.getBaselineRev(tabA.path)).toBe("rev-p1-forced");
      expect(pane2.controller.hasConflict(tabA.path)).toBe(true);

      await pane2.controller.reloadActiveFromDisk();
      expect(pane2.controller.hasConflict(tabA.path)).toBe(false);
      expect(pane2.controller.getBaselineRev(tabA.path)).toBe("rev-p1-forced");
      expect(pane2.onConflictChange).toHaveBeenLastCalledWith(false);
    } finally {
      pane1.controller.destroy();
      pane1.parent.remove();
      pane2?.controller.destroy();
      pane2?.parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("delivers one save settlement for lint-written bytes and emits note-saved once", async () => {
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockResolvedValue({ content: "disk v1 linted", rev: "rev-linted" });
    const { controller, view, parent, services } = makeCasPane(
      "pane-cas-settlement",
      tabA,
      { saveFileWithRev },
    );
    const emit = vi.mocked(services.emitLifecycleEvent!);
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));
      emit.mockClear();

      view.dispatch({ changes: { from: view.state.doc.length, insert: "   " } });
      await controller.saveTab(tabA.id);

      expect(saveFileWithRev).toHaveBeenCalledTimes(1);
      expect(view.state.doc.toString()).toBe("disk v1 linted");
      expect(controller.isDirty(tabA.id)).toBe(false);
      expect(controller.getSavedFingerprint(tabA.path)).toBe(
        savedTextFingerprint("disk v1 linted"),
      );
      expect(
        emit.mock.calls.filter(([event]) => event === "workspace:note-saved"),
      ).toHaveLength(1);
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("shares the canonical saved fingerprint across split panes for lint-written bytes", async () => {
    editorControllerRegistry.clear();
    const authority = new DocumentAuthority();
    let disk = "Initial text";
    let revNum = 1;
    const ioOverrides: Partial<NoteIO> = {
      readFileWithRev: vi.fn(async () => ({ content: disk, rev: `r${revNum}` })),
      saveFileWithRev: vi.fn(async (_path: string, content: string) => {
        // Save-time lint rewrites the written bytes away from the sent text.
        disk = `${content.trimEnd()} linted`;
        revNum += 1;
        return { content: disk, rev: `r${revNum}` };
      }),
    };
    const tabA2: ViewTabInfo = { id: "tab-a-fp2", path: tabA.path, title: "a" };
    const paneA = makeController(
      tabA,
      ioOverrides,
      { documentAuthority: authority },
      "pane-fp-a",
    );
    const paneB = makeController(
      tabA2,
      ioOverrides,
      { documentAuthority: authority },
      "pane-fp-b",
    );
    const parentA = document.createElement("div");
    const parentB = document.createElement("div");
    document.body.append(parentA, parentB);
    const viewA = new EditorView({ parent: parentA });
    const viewB = new EditorView({ parent: parentB });
    try {
      paneA.controller.setView(viewA);
      paneB.controller.setView(viewB);
      // Only pane A is broadcast-registered: pane B's only shared baseline is
      // the canonical authority.
      editorControllerRegistry.register("pane-fp-a", paneA.controller);
      await vi.waitFor(() =>
        expect(paneA.controller.getAppliedDocPath()).toBe(tabA.path),
      );
      await vi.waitFor(() =>
        expect(paneB.controller.getAppliedDocPath()).toBe(tabA.path),
      );

      viewA.dispatch({
        changes: { from: viewA.state.doc.length, insert: "   " },
      });
      await paneA.controller.saveTab(tabA.id);

      const expected = savedTextFingerprint("Initial text linted");
      expect(paneA.controller.getSavedFingerprint(tabA.path)).toBe(expected);
      expect(paneB.controller.getSavedFingerprint(tabA.path)).toBe(expected);
      expect(viewB.state.doc.toString()).toBe("Initial text linted");
    } finally {
      paneA.controller.destroy();
      paneB.controller.destroy();
      parentA.remove();
      parentB.remove();
      editorControllerRegistry.clear();
    }
  });

  it("rekeys the canonical saved fingerprint and revision with a rename", async () => {
    editorControllerRegistry.clear();
    const readFileWithRev = vi.fn().mockResolvedValue({
      content: "disk v1",
      rev: "rev-1",
      fingerprint: "6:rust-v1:rust-v1",
    });
    const renamedPath = "/v/a-renamed.md";
    const { controller, parent } = makeCasPane("pane-cas-rekey", tabA, {
      readFileWithRev,
    });
    try {
      await vi.waitFor(() => expect(controller.getAppliedDocPath()).toBe(tabA.path));
      expect(controller.getSavedFingerprint(tabA.path)).toBe("6:rust-v1:rust-v1");

      controller.renameDoc(tabA.path, renamedPath);

      expect(controller.getSavedFingerprint(tabA.path)).toBeUndefined();
      expect(controller.getSavedFingerprint(renamedPath)).toBe("6:rust-v1:rust-v1");
      expect(controller.getBaselineRev(renamedPath)).toBe("rev-1");
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
    }
  });

  it("repopulates a newly attached EditorView via setView after destroy", async () => {
    const tabA: ViewTabInfo = { id: "tab-reattach", path: "notes/reattach.md", title: "reattach" };
    const pane = makeCasPane("pane-reattach", tabA);
    const parent2 = document.createElement("div");
    document.body.appendChild(parent2);
    try {
      await vi.waitFor(() => expect(pane.view.state.doc.toString()).toBe("disk v1"));
      pane.controller.destroy();
      expect(pane.controller.getAppliedDocPath()).toBeNull();

      const view2 = new EditorView({ parent: parent2 });
      pane.controller.setView(view2);
      await vi.waitFor(() => expect(view2.state.doc.toString()).toBe("disk v1"));
    } finally {
      pane.controller.destroy();
      pane.parent.remove();
      parent2.remove();
      editorControllerRegistry.clear();
    }
  });
});

describe("dirty settling after authority saves", () => {
  it("clears dirty after a debounced authority autosave", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const { controller, io, view, parent } = makeCasPane("pane-dirty-1", tabA);
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.getAppliedDocPath()).toBe(tabA.path);
      view.dispatch({ changes: { from: view.state.doc.length, insert: " edit" } });
      expect(controller.isDirty(tabA.id)).toBe(true);
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(io.saveFileWithRev).toHaveBeenCalled();
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(controller.isDirty(tabA.id)).toBe(false);
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("split panes settle clean after an autosave", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const pane1 = makeCasPane("pane-dirty-split-1", tabA);
    const tabA2: ViewTabInfo = { id: "tab-a-2", path: tabA.path, title: "a" };
    const pane2 = makeCasPane("pane-dirty-split-2", tabA2, {
      readFileWithRev: pane1.io.readFileWithRev,
    });
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(pane1.controller.getAppliedDocPath()).toBe(tabA.path);
      expect(pane2.controller.getAppliedDocPath()).toBe(tabA.path);

      pane1.view.dispatch({ changes: { from: pane1.view.state.doc.length, insert: " edit" } });
      expect(pane2.view.state.doc.toString()).toBe(pane1.view.state.doc.toString());
      expect(pane1.controller.isDirty(tabA.id)).toBe(true);
      expect(pane2.controller.isDirty(tabA2.id)).toBe(true);

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      expect(pane1.io.saveFileWithRev).toHaveBeenCalledTimes(1);
      expect(pane1.controller.hasConflict(tabA.path)).toBe(false);
      expect(pane2.controller.hasConflict(tabA.path)).toBe(false);
      expect(pane1.controller.getDirtyDocPaths()).toEqual([]);
      expect(pane2.controller.getDirtyDocPaths()).toEqual([]);
      expect(pane1.controller.isDirty(tabA.id)).toBe(false);
      expect(pane2.controller.isDirty(tabA2.id)).toBe(false);
    } finally {
      pane1.controller.destroy();
      pane1.parent.remove();
      pane2.controller.destroy();
      pane2.parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("explicit save clears dirty", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const { controller, io, view, parent } = makeCasPane("pane-dirty-2", tabA);
    try {
      await vi.advanceTimersByTimeAsync(1);
      view.dispatch({ changes: { from: view.state.doc.length, insert: " edit" } });
      await controller.saveTab(tabA.id);
      expect(io.saveFileWithRev).toHaveBeenCalled();
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(controller.isDirty(tabA.id)).toBe(false);
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("never projects saved when an edit lands during an in-flight save", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const firstWrite = Promise.withResolvers<void>();
    const secondWrite = Promise.withResolvers<void>();
    let writes = 0;
    const saveFileWithRev = vi.fn(async (_path: string, content: string) => {
      writes += 1;
      if (writes === 1) await firstWrite.promise;
      if (writes === 2) await secondWrite.promise;
      return { content, rev: `rev:${content}` };
    });
    const { controller, io, view, parent } = makeCasPane(
      "pane-dirty-mid-save",
      tabA,
      { saveFileWithRev },
    );
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.getAppliedDocPath()).toBe(tabA.path);

      view.dispatch({ changes: { from: view.state.doc.length, insert: " first" } });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(saveFileWithRev).toHaveBeenCalledTimes(1);

      // The user edits while the first write is still in flight.
      const setSaveStatus = vi.mocked(io.setSaveStatus);
      setSaveStatus.mockClear();
      view.dispatch({ changes: { from: view.state.doc.length, insert: " second" } });

      firstWrite.resolve();
      await vi.advanceTimersByTimeAsync(1);
      expect(saveFileWithRev).toHaveBeenCalledTimes(2);
      expect(controller.isDirty(tabA.id)).toBe(true);
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);
      expect(setSaveStatus).not.toHaveBeenCalledWith("saved");
      expect(setSaveStatus).toHaveBeenLastCalledWith("unsaved");

      secondWrite.resolve();
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.isDirty(tabA.id)).toBe(false);
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(setSaveStatus).toHaveBeenLastCalledWith("saved");
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("an edit landing during the autosave write keeps the document dirty until the retry lands", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const gate = Promise.withResolvers<void>();
    const saveFileWithRev = vi
      .fn()
      .mockImplementationOnce(async (_p, c: string) => {
        await gate.promise;
        return { content: c, rev: `rev:${c}` };
      })
      .mockImplementation(async (_p, c: string) => ({ content: c, rev: `rev:${c}` }));
    const { controller, io, view, parent } = makeCasPane("pane-dirty-3", tabA, {
      saveFileWithRev,
    });
    try {
      await vi.advanceTimersByTimeAsync(1);
      view.dispatch({ changes: { from: view.state.doc.length, insert: " first" } });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);
      expect(saveFileWithRev).toHaveBeenCalledTimes(1);

      // The user keeps typing while the write is in flight.
      view.dispatch({ changes: { from: view.state.doc.length, insert: " second" } });
      expect(controller.isDirty(tabA.id)).toBe(true);

      gate.resolve();
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      expect(saveFileWithRev).toHaveBeenCalledTimes(2);
      expect(io.saveFileWithRev).toHaveBeenLastCalledWith(
        tabA.path,
        "disk v1 first second",
        { expectedRev: "rev:disk v1 first", force: false },
      );
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(controller.isDirty(tabA.id)).toBe(false);
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("autosave settles clean when the backend lints the saved bytes", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockImplementation(async (_p, c: string) => ({
        content: `${c} (linted)`,
        rev: `rev:${c}`,
      }));
    const { controller, view, parent } = makeCasPane("pane-dirty-5", tabA, {
      saveFileWithRev,
    });
    try {
      await vi.advanceTimersByTimeAsync(1);
      view.dispatch({ changes: { from: view.state.doc.length, insert: " edit" } });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      expect(saveFileWithRev).toHaveBeenCalled();
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(controller.isDirty(tabA.id)).toBe(false);
      expect(view.state.doc.toString()).toBe("disk v1 edit (linted)");
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("a conflict keeps the document dirty until keep-mine resolves it", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const saveFileWithRev = vi
      .fn()
      .mockRejectedValueOnce(conflictError())
      .mockImplementation(async (_p, c: string) => ({ content: c, rev: `rev:${c}` }));
    const { controller, view, parent } = makeCasPane("pane-dirty-4", tabA, {
      saveFileWithRev,
    });
    try {
      await vi.advanceTimersByTimeAsync(1);
      view.dispatch({ changes: { from: view.state.doc.length, insert: " edit" } });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      expect(controller.hasConflict(tabA.path)).toBe(true);
      expect(controller.getDirtyDocPaths()).toEqual([tabA.path]);
      expect(controller.isDirty(tabA.id)).toBe(true);

      await controller.keepMine(tabA.id);
      expect(controller.hasConflict(tabA.path)).toBe(false);
      expect(controller.getDirtyDocPaths()).toEqual([]);
      expect(controller.isDirty(tabA.id)).toBe(false);
    } finally {
      controller.destroy();
      parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });

  it("a pane that does not hold the document never reports it dirty", async () => {
    vi.useFakeTimers();
    editorControllerRegistry.clear();
    const pane1 = makeCasPane("pane-owner-1", tabA);
    const pane2 = makeCasPane("pane-other-2", tabB);
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(pane1.controller.getAppliedDocPath()).toBe(tabA.path);
      expect(pane2.controller.getAppliedDocPath()).toBe(tabB.path);

      pane1.view.dispatch({
        changes: { from: pane1.view.state.doc.length, insert: " edit" },
      });
      expect(pane1.controller.isDirty(tabA.id)).toBe(true);
      // The other pane has no lease or cached copy of a.md: it does not carry
      // a dirty flag only the authority can clear.
      expect(pane2.controller.getDirtyDocPaths()).toEqual([]);
      expect(pane1.controller.isPathDirty(tabA.path)).toBe(true);

      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100);

      expect(pane1.io.saveFileWithRev).toHaveBeenCalled();
      expect(pane1.controller.getDirtyDocPaths()).toEqual([]);
      expect(pane2.controller.getDirtyDocPaths()).toEqual([]);
      expect(pane1.controller.isPathDirty(tabA.path)).toBe(false);
    } finally {
      pane1.controller.destroy();
      pane1.parent.remove();
      pane2.controller.destroy();
      pane2.parent.remove();
      editorControllerRegistry.clear();
      vi.useRealTimers();
    }
  });
});

describe("note embed host capabilities", () => {
  it("reads live buffer text from another pane before the preview read", async () => {
    editorControllerRegistry.clear();
    const path = "/v/live.md";
    const readPreviewText = vi.fn();
    const config = linkSurfaceConfig(
      makeStubServices({
        readPreviewText,
        getOpenTabPaths: () => new Set([path]),
      }),
      () => "/v/host.md",
    );
    const { controller: holder } = makeController(
      { ...tabB, path, title: "live" },
      {},
      {},
      "leaf-holder",
    );
    vi.spyOn(holder, "getLoadedDocTextForPath").mockReturnValue("live text");
    editorControllerRegistry.register("leaf-holder", holder);
    try {
      await expect(config.readNoteText(path)).resolves.toBe("live text");
      expect(readPreviewText).not.toHaveBeenCalled();
    } finally {
      editorControllerRegistry.clear();
    }
  });

  it("ignores a closed note's registry text in favor of the preview read", async () => {
    editorControllerRegistry.clear();
    const path = "/v/closed.md";
    const readPreviewText = vi.fn(async () => "disk preview");
    const config = linkSurfaceConfig(
      makeStubServices({ readPreviewText, getOpenTabPaths: () => new Set() }),
      () => "/v/host.md",
    );
    const { controller: holder } = makeController(
      { ...tabB, path, title: "closed" },
      {},
      {},
      "leaf-closed",
    );
    vi.spyOn(holder, "getLoadedDocTextForPath").mockReturnValue("stale cache");
    editorControllerRegistry.register("leaf-closed", holder);
    try {
      await expect(config.readNoteText(path)).resolves.toBe("disk preview");
    } finally {
      editorControllerRegistry.clear();
    }
  });

  it("falls back to the preview read, then null", async () => {
    editorControllerRegistry.clear();
    const readPreviewText = vi.fn(async () => "disk preview");
    const config = linkSurfaceConfig(
      makeStubServices({ readPreviewText }),
      () => null,
    );
    await expect(config.readNoteText("/v/a.md")).resolves.toBe("disk preview");
    readPreviewText.mockRejectedValueOnce(new Error("gone"));
    await expect(config.readNoteText("/v/gone.md")).resolves.toBeNull();
  });

  it("opens a resolved note at its subpath in edit mode with the leaf mode", () => {
    const openNote = vi.fn();
    const config = linkSurfaceConfig(
      makeStubServices({
        openNote,
        findLinkTarget: () => ({
          type: "note" as const,
          path: "Projects/Target.md",
          name: "Target",
        }),
      }),
      () => "/v/host.md",
    );
    config.openLinkToEdit("Target", { mode: "split", subpath: "Section" });
    expect(openNote).toHaveBeenCalledWith("Projects/Target.md", {
      mode: "split",
      subpath: "Section",
      viewMode: "edit",
    });
  });

  it("creates an unresolved embed target through the shared note flow", () => {
    const createNoteFromQuery = vi.fn(async () => true);
    const config = linkSurfaceConfig(
      makeStubServices({ findLinkTarget: () => undefined, createNoteFromQuery }),
      () => "/v/host.md",
    );
    config.openLinkToEdit("Missing", { mode: "tab", subpath: "Heading" });
    expect(createNoteFromQuery).toHaveBeenCalledWith(
      "Missing",
      expect.objectContaining({
        sourcePath: "/v/host.md",
        mode: "tab",
        subpath: "Heading",
      }),
    );
  });
});

describe("EditorController note-open state machine", () => {
  afterEach(() => {
    editorControllerRegistry.clear();
    vi.unstubAllGlobals();
  });

  it("cold, prepared, and cached opens produce identical finish effects", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    const text = "# Heading\n\nline 3\nline 4\n\n# Next";
    const tabViewState = {
      type: "markdown",
      version: 2,
      scroll: { top: 42, anchorLine: 2, anchorOffset: 0 },
      selection: { anchor: 4, head: 4 },
      folds: { lines: 6, folds: [{ from: 1, to: 2 }] },
      propertiesCollapsed: true,
      mode: "edit",
      sourceMode: false,
    };
    const diskViewState = {
      type: "markdown",
      version: 2,
      scroll: { top: 99, anchorLine: 4, anchorOffset: 0 },
      selection: { anchor: 20, head: 20 },
      folds: { lines: 6, folds: [{ from: 2, to: 3 }] },
      propertiesCollapsed: false,
    };
    const tab: ViewTabInfo = {
      id: "tab-finish",
      path: "/v/finish.md",
      title: "finish",
      line: 6,
      focusOnOpen: true,
      viewState: tabViewState,
    };

    const run = async (kind: "cold" | "prepared" | "cached") => {
      editorControllerRegistry.clear();
      const readFileWithRev = vi.fn(async (path: string) => ({
        content: path === tab.path ? text : "other note",
        rev: "rev-1",
        viewState: path === tab.path ? diskViewState : undefined,
      }));
      const queueDocStats = vi.fn();
      const onDocumentReady = vi.fn();
      const emitLifecycleEvent = vi.fn();
      const setSaveStatus = vi.fn();
      const { controller, io } = makeController(
        tab,
        { readFileWithRev, setSaveStatus },
        { paneStatus: { queueDocStats } as never, emitLifecycleEvent },
        `leaf-finish-${kind}`,
        { onDocumentReady },
      );
      controller.setCurrentTab(tab);
      let prepared: EditorState | null = null;
      if (kind === "prepared") {
        prepared = await controller.prepareInitialState(tab);
        expect(prepared).not.toBeNull();
      }
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const view = prepared
        ? new EditorView({ state: prepared, parent })
        : new EditorView({ parent });
      const focusBody = vi.spyOn(controller, "focusBody");
      controller.setView(view);
      await tick();
      await tick();
      if (kind === "cached") {
        controller.setCurrentTab(tabB);
        await controller.showTab(tabB);
        await tick();
        await tick();
        queueDocStats.mockClear();
        onDocumentReady.mockClear();
        emitLifecycleEvent.mockClear();
        setSaveStatus.mockClear();
        focusBody.mockClear();
        controller.setCurrentTab(tab);
        await controller.showTab(tab);
        await tick();
        await tick();
      }
      const capture = controller.captureCurrentViewState();
      const statsCall = queueDocStats.mock.calls.at(-1)?.[2];
      const snapshot = {
        appliedPath: controller.getAppliedDocPath(),
        doc: view.state.doc.toString(),
        selection: {
          anchor: view.state.selection.main.anchor,
          head: view.state.selection.main.head,
        },
        foldCount: foldedRanges(view.state).size,
        folds: capture?.folds,
        propertiesCollapsed: capture?.propertiesCollapsed,
        scrollTop: view.scrollDOM.scrollTop,
        saveStatus: setSaveStatus.mock.calls.at(-1)?.[0],
        statsText:
          typeof statsCall === "function" ? statsCall() : statsCall,
        ready: onDocumentReady.mock.calls,
        activeEvents: emitLifecycleEvent.mock.calls.filter(
          ([event]) => event === "workspace:active-note-changed",
        ),
        focusCalls: focusBody.mock.calls,
      };
      if (kind === "cached") {
        expect(io.readFileWithRev).toHaveBeenCalledTimes(2);
      } else {
        expect(io.readFileWithRev).toHaveBeenCalledTimes(1);
      }
      controller.destroy();
      view.destroy();
      parent.remove();
      return snapshot;
    };

    const cold = await run("cold");
    const prepared = await run("prepared");
    const cached = await run("cached");

    expect(prepared).toEqual(cold);
    expect(cached).toEqual(cold);
    expect(cold).toEqual({
      appliedPath: tab.path,
      doc: text,
      selection: {
        anchor: text.indexOf("# Next"),
        head: text.indexOf("# Next"),
      },
      foldCount: 1,
      folds: { lines: 6, folds: [{ from: 1, to: 5 }] },
      propertiesCollapsed: true,
      scrollTop: 42,
      saveStatus: "saved",
      statsText: text,
      ready: [[tab.path]],
      activeEvents: [
        ["workspace:active-note-changed", { path: tab.path, title: tab.title }],
      ],
      focusCalls: [[text.indexOf("# Next")]],
    });
  });

  it("does not apply a prepared open when the tab path changed during the handoff", async () => {
    const onDocumentReady = vi.fn();
    const { controller } = makeController(
      tabA,
      { readFileWithRev: vi.fn().mockResolvedValue({ content: "a content", rev: "r1" }) },
      {},
      "leaf-prepared-path",
      { onDocumentReady },
    );
    controller.setCurrentTab(tabA);
    const prepared = await controller.prepareInitialState(tabA);
    expect(prepared).not.toBeNull();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: prepared!, parent });
    const setState = vi.spyOn(view, "setState");
    controller.setView(view);
    controller.setCurrentTab({ ...tabA, path: "/v/stale.md", title: "stale" });
    await tick();
    await tick();

    expect(setState).not.toHaveBeenCalled();
    expect(controller.getAppliedDocPath()).toBeNull();
    expect(onDocumentReady).not.toHaveBeenCalled();
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("drops a prepared handoff when the active tab switched away before it finishes", async () => {
    const onDocumentReady = vi.fn();
    const { controller } = makeController(
      tabA,
      {
        readFileWithRev: vi.fn(async (path: string) => ({
          content: path === tabA.path ? "a content" : "b content",
          rev: "r1",
        })),
      },
      {},
      "leaf-prepared-tab",
      { onDocumentReady },
    );
    controller.setCurrentTab(tabA);
    const prepared = await controller.prepareInitialState(tabA);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: prepared!, parent });
    const setState = vi.spyOn(view, "setState");
    controller.setView(view);
    controller.setCurrentTab(tabB);
    await tick();
    await tick();

    expect(setState).not.toHaveBeenCalled();
    expect(controller.getAppliedDocPath()).toBeNull();
    expect(onDocumentReady).not.toHaveBeenCalled();
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("does not apply a cold read whose tab epoch advanced mid-read", async () => {
    const read = Promise.withResolvers<{ content: string; rev: string }>();
    const onDocumentReady = vi.fn();
    const { controller } = makeController(
      tabA,
      { readFileWithRev: vi.fn(() => read.promise) },
      {},
      "leaf-epoch",
      { onDocumentReady },
    );
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await Promise.resolve();
    controller.setCurrentTab({ ...tabA, docEpoch: 1 });
    read.resolve({ content: "stale content", rev: "r1" });
    await tick();
    await tick();

    expect(controller.getAppliedDocPath()).toBeNull();
    expect(view.state.doc.toString()).toBe("");
    expect(onDocumentReady).not.toHaveBeenCalled();
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("cancels an earlier prepared read when a newer prepare starts", async () => {
    const readA = Promise.withResolvers<{ content: string; rev: string }>();
    const readB = Promise.withResolvers<{ content: string; rev: string }>();
    const readFileWithRev = vi.fn((path: string) =>
      path === tabA.path ? readA.promise : readB.promise,
    );
    const onDocumentReady = vi.fn();
    const { controller } = makeController(
      tabA,
      { readFileWithRev },
      {},
      "leaf-prepared-token",
      { onDocumentReady },
    );
    controller.setCurrentTab(tabA);
    const pendingA = controller.prepareInitialState(tabA);
    controller.setCurrentTab(tabB);
    const pendingB = controller.prepareInitialState(tabB);
    readB.resolve({ content: "b content", rev: "r-b" });
    readA.resolve({ content: "a content", rev: "r-a" });
    const [preparedA, preparedB] = await Promise.all([pendingA, pendingB]);

    expect(preparedA).toBeNull();
    expect(preparedB?.doc.toString()).toBe("b content");

    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: preparedB!, parent });
    controller.setView(view);
    await tick();
    await tick();
    expect(controller.getAppliedDocPath()).toBe(tabB.path);
    expect(onDocumentReady).toHaveBeenCalledTimes(1);
    expect(onDocumentReady).toHaveBeenCalledWith(tabB.path);
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("awaits an early prefetched read once and never issues a second read", async () => {
    const readFileWithRev = vi.fn().mockResolvedValue({
      content: "disk content",
      rev: "disk-rev",
    });
    const { controller, io } = makeController(
      tabA,
      { readFileWithRev },
      {},
      "leaf-prefetch",
    );
    controller.setCurrentTab(tabA);
    const prefetched = Promise.resolve({
      content: "prefetched content",
      rev: "prefetched-rev",
      viewState: {
        type: "markdown",
        selection: { anchor: 2, head: 2 },
      },
      fingerprint: "4:abc:abc",
    });
    const state = await controller.prepareInitialState(tabA, prefetched);

    expect(state?.doc.toString()).toBe("prefetched content");
    expect(io.readFileWithRev).not.toHaveBeenCalled();
    expect(controller.getSavedFingerprint(tabA.path)).toBe("4:abc:abc");

    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: state!, parent });
    const setState = vi.spyOn(view, "setState");
    controller.setView(view);
    await tick();
    await tick();

    expect(io.readFileWithRev).not.toHaveBeenCalled();
    expect(setState).not.toHaveBeenCalled();
    expect(controller.getAppliedDocPath()).toBe(tabA.path);
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("surfaces an early prefetched read failure without a second read", async () => {
    const readFileWithRev = vi.fn().mockResolvedValue({
      content: "should not read",
      rev: "r1",
    });
    const onDocumentLoadError = vi.fn();
    const { controller, io } = makeController(
      tabA,
      { readFileWithRev, setStatus: vi.fn() },
      {},
      "leaf-prefetch-fail",
      { onDocumentLoadError },
    );
    controller.setCurrentTab(tabA);
    const prefetched = Promise.reject(new Error("early read failed"));
    void prefetched.catch(() => {});
    const state = await controller.prepareInitialState(tabA, prefetched);

    expect(state?.doc.toString()).toBe("");
    expect(io.readFileWithRev).not.toHaveBeenCalled();
    expect(onDocumentLoadError).toHaveBeenCalledWith(tabA.path);
    controller.destroy();
  });

  it("removes the eager initialState and lazily memoizes one fallback state", async () => {
    const { controller, io } = makeController(
      tabA,
      {
        readFile: vi.fn().mockRejectedValue(new Error("read failed")),
        setStatus: vi.fn(),
      },
      {},
      "leaf-lazy-fallback",
    );
    expect("initialState" in controller).toBe(false);
    controller.setCurrentTab(tabA);
    const failed = await controller.prepareInitialState(tabA);
    const failedAgain = await controller.prepareInitialState(tabA);
    const viewTab: ViewTabInfo = {
      id: "view-tab",
      path: "view://graph",
      title: "graph",
    };
    const viewFallback = await controller.prepareInitialState(viewTab);

    expect(failed?.doc.toString()).toBe("");
    expect(failedAgain).toBe(failed);
    expect(viewFallback).toBe(failed);
    expect(io.readFile).toHaveBeenCalledTimes(2);
    controller.destroy();
  });

  it("does not finish a failed prepared open or swap the fallback view", async () => {
    const onDocumentReady = vi.fn();
    const onDocumentLoadError = vi.fn();
    const { controller } = makeController(
      tabA,
      {
        readFile: vi.fn().mockRejectedValue(new Error("read failed")),
        setStatus: vi.fn(),
      },
      {},
      "leaf-failed-prepared",
      { onDocumentReady, onDocumentLoadError },
    );
    controller.setCurrentTab(tabA);
    const prepared = await controller.prepareInitialState(tabA);
    expect(prepared).not.toBeNull();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: prepared!, parent });
    const setState = vi.spyOn(view, "setState");
    controller.setView(view);
    await tick();
    await tick();

    expect(onDocumentLoadError).toHaveBeenCalledWith(tabA.path);
    expect(controller.getAppliedDocPath()).toBeNull();
    expect(onDocumentReady).not.toHaveBeenCalled();
    expect(setState).not.toHaveBeenCalled();
    controller.destroy();
    view.destroy();
    parent.remove();
  });

  it("applies the saved disk view state when the tab carries none", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    const text = "---\ntitle: x\n---\n\n# Heading";
    const diskViewState = {
      type: "markdown",
      version: 2,
      scroll: { top: 0, anchorLine: 4, anchorOffset: 0 },
      selection: { anchor: text.indexOf("# Heading"), head: text.indexOf("# Heading") },
      folds: { lines: 5, folds: [{ from: 1, to: 2 }] },
      propertiesCollapsed: true,
    };
    const diskTab: ViewTabInfo = {
      id: "tab-disk-view-state",
      path: "/v/disk-view-state.md",
      title: "disk-view-state",
    };
    const { controller } = makeController(
      diskTab,
      {
        readFileWithRev: vi.fn().mockResolvedValue({
          content: text,
          rev: "r1",
          viewState: diskViewState,
        }),
      },
      {},
      "leaf-disk-view-state",
    );
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ parent });
    controller.setView(view);
    await tick();
    await tick();

    expect(view.state.selection.main.head).toBe(text.indexOf("# Heading"));
    expect(foldedRanges(view.state).size).toBe(1);
    expect(controller.captureCurrentViewState()?.propertiesCollapsed).toBe(true);
    controller.destroy();
    view.destroy();
    parent.remove();
  });
});
