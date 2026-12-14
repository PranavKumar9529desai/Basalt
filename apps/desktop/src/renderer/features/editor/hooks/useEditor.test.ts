// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChangeBatch, ViewTabInfo } from "@workspace/views";
import { useEditor } from "./useEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type DiskPayload = { content: string; rev?: string };
type FileChangedHandler = (batch: FileChangeBatch) => Promise<void>;

// Shared with the module mocks below: the fake controller records reloads,
// and the disk read stays pending until the test resolves it.
const harness = vi.hoisted(() => ({
  reloads: 0,
  readPromise: null as Promise<DiskPayload> | null,
  resolveRead: null as ((payload: DiskPayload) => void) | null,
  onFileChanged: null as FileChangedHandler | null,
}));

vi.mock("@codemirror/view", () => ({ EditorView: class {} }));

vi.mock("@workspace/editor", () => ({
  MERMAID_APPEARANCE_EVENT: "mermaid-appearance-changed",
  clearDrawingSvgCache: () => {},
  invalidateBlockWidgets: () => {},
  requestPreviewRebuild: () => {},
}));

vi.mock("@workspace/keybindings", () => ({
  useKeybindingService: () => ({}),
}));

vi.mock("@workspace/utils", () => ({
  useEventListener: () => {},
}));

vi.mock("@workspace/views", () => ({
  useViewServices: () => ({
    getActiveNote: () => null,
    getPastePolicy: () => undefined,
    refreshVaultTree: async () => {},
    isIndexing: () => false,
    onTabStructureChanged: () => () => {},
    onFileChanged: (handler: FileChangedHandler) => {
      harness.onFileChanged = handler;
      return () => {};
    },
  }),
}));

vi.mock("../lib/controller", () => ({
  EditorController: class {
    setCurrentTab(): void {}
    showTab(): Promise<void> {
      return Promise.resolve();
    }
    setView(): void {}
    prune(): Promise<void> {
      return Promise.resolve();
    }
    flushIfDirty(): void {}
    destroy(): void {}
    invalidateDocumentPath(): void {}
    getCachedDocText(): string {
      return "cached text";
    }
    isDirty(): boolean {
      return false;
    }
    syncBaselineRev(): void {}
    setConflictState(): void {}
    reloadActiveFromDisk(): Promise<void> {
      harness.reloads += 1;
      return Promise.resolve();
    }
    keepMine(): Promise<void> {
      return Promise.resolve();
    }
    saveConflictCopy(): Promise<null> {
      return Promise.resolve(null);
    }
  },
}));

vi.mock("../lib/controller/saveCas", () => ({
  readNotePayload: () => harness.readPromise,
}));

vi.mock("../lib/registry", () => ({
  getEditorControllerRegistry: () => undefined,
}));

vi.mock("./useNoteIO", () => ({
  useNoteIO: () => ({ setStatus: () => {} }),
}));

vi.mock("../store", () => ({
  useTableCursorStore: Object.assign(() => ({}), {
    getState: () => ({ setTableCursor: () => {} }),
  }),
}));

function Harness({ tab }: { tab: ViewTabInfo }) {
  useEditor(tab, "pane-1");
  return null;
}

const tabA: ViewTabInfo = {
  id: "t1",
  path: "a.md",
  title: "a.md",
  viewType: "markdown",
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function mount(tab: ViewTabInfo): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const currentRoot = root;
  await act(async () => {
    currentRoot.render(createElement(Harness, { tab }));
  });
}

async function switchTab(tab: ViewTabInfo): Promise<void> {
  const currentRoot = root;
  if (!currentRoot) throw new Error("switchTab before mount");
  await act(async () => {
    currentRoot.render(createElement(Harness, { tab }));
  });
}

function armRead(): void {
  harness.readPromise = new Promise<DiskPayload>((resolve) => {
    harness.resolveRead = resolve;
  });
}

function batchFor(path: string): FileChangeBatch {
  return {
    paths: new Set([path]),
    changes: [{ path, kind: "modified", needsTreeRefresh: false }],
    needsTreeRefresh: false,
  };
}

// Fires the external-change batch, then resolves the pending disk read after
// `nextTab` (when given) has replaced the active tab.
async function runReconcile(nextTab: ViewTabInfo | null): Promise<void> {
  armRead();
  const handler = harness.onFileChanged;
  if (!handler) throw new Error("onFileChanged handler was not registered");
  let done: Promise<void> | null = null;
  await act(async () => {
    done = handler(batchFor(tabA.path));
  });
  if (nextTab) await switchTab(nextTab);
  const resolveRead = harness.resolveRead;
  if (!resolveRead) throw new Error("disk read was not started");
  await act(async () => {
    resolveRead({ content: "changed on disk", rev: "r2" });
    await done;
  });
}

beforeEach(() => {
  harness.reloads = 0;
  harness.readPromise = null;
  harness.resolveRead = null;
  harness.onFileChanged = null;
});

afterEach(async () => {
  const currentRoot = root;
  root = null;
  if (currentRoot) {
    await act(async () => {
      currentRoot.unmount();
    });
  }
  container?.remove();
  container = null;
});

describe("useEditor external file-change reconciliation", () => {
  it("reloads the active tab when it is unchanged through the disk read", async () => {
    await mount(tabA);
    await runReconcile(null);
    expect(harness.reloads).toBe(1);
  });

  it("reloads the active tab even if an unrelated re-render occurs during the disk read", async () => {
    await mount(tabA);
    await runReconcile({ ...tabA });
    expect(harness.reloads).toBe(1);
  });

  it("skips the reload when the active tab switches during the disk read", async () => {
    await mount(tabA);
    await runReconcile({
      id: "t2",
      path: "b.md",
      title: "b.md",
      viewType: "markdown",
    });
    expect(harness.reloads).toBe(0);
  });

  it("skips the reload when the active tab path changes during the disk read", async () => {
    await mount(tabA);
    await runReconcile({ ...tabA, path: "renamed.md", title: "renamed.md" });
    expect(harness.reloads).toBe(0);
  });

  it("skips the reload when the editor unmounts during the disk read", async () => {
    await mount(tabA);
    armRead();
    const handler = harness.onFileChanged;
    if (!handler) throw new Error("onFileChanged handler was not registered");
    let done: Promise<void> | null = null;
    await act(async () => {
      done = handler(batchFor(tabA.path));
    });
    const currentRoot = root;
    root = null;
    if (currentRoot) {
      await act(async () => {
        currentRoot.unmount();
      });
    }
    const resolveRead = harness.resolveRead;
    if (!resolveRead) throw new Error("disk read was not started");
    await act(async () => {
      resolveRead({ content: "changed on disk", rev: "r2" });
      await done;
    });
    expect(harness.reloads).toBe(0);
  });
});
