// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChangeBatch, ViewTabInfo } from "@workspace/views";
import { useEditor } from "./useEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type DiskPayload = { content: string; rev?: string };
type FileChangedHandler = (batch: FileChangeBatch) => Promise<void>;
type NoArgsHandler = () => void;

// Shared with the module mocks below: the fake controller records reloads,
// and the disk read stays pending until the test resolves it. The counters
// record every unit of editor invalidation work (drawing-cache clears,
// widget invalidations, preview rebuilds, disk reads, reloads, per-path
// cache drops) so relevance/inactive tests can prove zero work happened.
const harness = vi.hoisted(() => ({
  reloads: 0,
  reads: 0,
  destroyed: 0,
  pruneCalls: 0,
  flushCalls: 0,
  lastController: null as unknown,
  drawingClears: 0,
  widgetInvalidations: 0,
  previewRebuilds: 0,
  invalidatedPaths: [] as string[],
  bufferInvalidations: [] as string[],
  paneActive: true,
  openPaths: null as Set<string> | null,
  readPromise: null as Promise<DiskPayload> | null,
  resolveRead: null as ((payload: DiskPayload) => void) | null,
  onFileChanged: null as FileChangedHandler | null,
  onTabStructureChanged: null as NoArgsHandler | null,
  onVaultTreeChanged: null as NoArgsHandler | null,
  onIndexingSettled: null as NoArgsHandler | null,
}));

vi.mock("@codemirror/view", () => ({ EditorView: class {} }));

vi.mock("@workspace/editor", () => ({
  MERMAID_APPEARANCE_EVENT: "mermaid-appearance-changed",
  clearDrawingSvgCache: () => {
    harness.drawingClears += 1;
  },
  invalidateBlockWidgets: () => {
    harness.widgetInvalidations += 1;
  },
  requestPreviewRebuild: () => {
    harness.previewRebuilds += 1;
  },
}));

vi.mock("@workspace/keybindings/react", () => ({
  useKeybindingService: () => ({}),
}));

vi.mock("@workspace/utils/react", () => ({
  useEventListener: () => {},
}));

vi.mock("@workspace/views/react", () => ({
  useViewServices: () => ({
    getActiveNote: () => null,
    getPastePolicy: () => undefined,
    refreshVaultTree: async () => {},
    isIndexing: () => false,
    isActiveEditorLeaf: () => harness.paneActive,
    getOpenTabPaths: () =>
      harness.openPaths ?? new Set(["a.md", "b.md"]),
    onTabStructureChanged: (cb: NoArgsHandler) => {
      harness.onTabStructureChanged = cb;
      return () => {};
    },
    onVaultTreeChanged: (cb: NoArgsHandler) => {
      harness.onVaultTreeChanged = cb;
      return () => {};
    },
    onIndexingSettled: (cb: NoArgsHandler) => {
      harness.onIndexingSettled = cb;
      return () => {};
    },
    onFileChanged: (handler: FileChangedHandler) => {
      harness.onFileChanged = handler;
      return () => {};
    },
  }),
}));

vi.mock("../lib/controller", () => ({
  EditorController: class {
    constructor() {
      harness.lastController = this;
    }
    setCurrentTab(): void {}
    showTab(): Promise<void> {
      return Promise.resolve();
    }
    setView(): void {}
    prune(): Promise<void> {
      harness.pruneCalls += 1;
      return Promise.resolve();
    }
    flushIfDirty(): void {
      harness.flushCalls += 1;
    }
    destroy(): void {
      if (harness.lastController === this) harness.destroyed += 1;
    }
    invalidateDocumentPath(path: string): void {
      harness.invalidatedPaths.push(path);
    }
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
  readNotePayload: () => {
    harness.reads += 1;
    return (
      harness.readPromise ??
      Promise.resolve({ content: "changed on disk", rev: "r2" })
    );
  },
}));

vi.mock("../lib/registry", () => ({
  getEditorControllerRegistry: () => undefined,
}));

vi.mock("../lib/controller/bufferInvalidation", () => ({
  scheduleBufferInvalidation: (_view: unknown, path: string) => {
    harness.bufferInvalidations.push(path);
  },
}));

vi.mock("./useNoteIO", () => ({
  useNoteIO: () => ({ setStatus: () => {} }),
}));

vi.mock("../store", () => ({
  useTableCursorStore: Object.assign(() => ({}), {
    getState: () => ({ setTableCursor: () => {} }),
  }),
}));

const visibleListeners = new Set<() => void>();

const fakeLeaf = {
  isVisible: () => harness.paneActive,
  onDidBecomeVisible: (listener: () => void) => {
    visibleListeners.add(listener);
    return {
      dispose: () => {
        visibleListeners.delete(listener);
      },
    };
  },
  onDidChangeVisibility: () => ({ dispose: () => {} }),
};

function Harness({ tab }: { tab: ViewTabInfo }) {
  const { handleReady } = useEditor(tab, "pane-1", fakeLeaf as never);
  // Hand the hook a live (fake) EditorView so widget/preview invalidation
  // call sites are reached and countable.
  useEffect(() => {
    handleReady({} as never);
  }, [handleReady]);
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


async function becomeVisible(): Promise<void> {
  await act(async () => {
    for (const listener of visibleListeners) listener();
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

beforeEach(() => {
  visibleListeners.clear();
  harness.reloads = 0;
  harness.reads = 0;
  harness.destroyed = 0;
  harness.pruneCalls = 0;
  harness.flushCalls = 0;
  harness.lastController = null;
  harness.drawingClears = 0;
  harness.widgetInvalidations = 0;
  harness.previewRebuilds = 0;
  harness.invalidatedPaths = [];
  harness.bufferInvalidations = [];
  harness.paneActive = true;
  harness.openPaths = null;
  harness.readPromise = null;
  harness.resolveRead = null;
  harness.onFileChanged = null;
  harness.onTabStructureChanged = null;
  harness.onVaultTreeChanged = null;
  harness.onIndexingSettled = null;
});

function expectNoGlobalWork(): void {
  expect(harness.drawingClears).toBe(0);
  expect(harness.widgetInvalidations).toBe(0);
  expect(harness.previewRebuilds).toBe(0);
  expect(harness.reads).toBe(0);
  expect(harness.reloads).toBe(0);
}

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
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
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

  it("does not destroy the controller after a StrictMode remount", async () => {
    const { StrictMode } = await import("react");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const currentRoot = root;
    await act(async () => {
      currentRoot.render(
        createElement(StrictMode, null, createElement(Harness, { tab: tabA })),
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(harness.destroyed).toBe(0);
  });

  it("defers prune from tab-structure changes off the click frame", async () => {
    await mount(tabA);
    const handler = harness.onTabStructureChanged;
    if (!handler) throw new Error("onTabStructureChanged handler missing");
    await act(async () => {
      handler();
    });
    expect(harness.pruneCalls).toBe(0);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(harness.pruneCalls).toBe(1);
  });

  it("defers dirty flush and prune until after the unmount frame", async () => {
    await mount(tabA);
    vi.useFakeTimers();
    try {
      const currentRoot = root;
      root = null;
      if (currentRoot) {
        await act(async () => {
          currentRoot.unmount();
        });
      }
      expect(harness.flushCalls).toBe(0);
      expect(harness.pruneCalls).toBe(0);
      await act(async () => {
        vi.runAllTimers();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(harness.flushCalls).toBe(1);
      expect(harness.pruneCalls).toBe(1);
      expect(harness.destroyed).toBe(1);
    } finally {
      vi.useRealTimers();
    }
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

  it("does no global invalidation work for an unrelated external batch", async () => {
    await mount(tabA);
    const handler = harness.onFileChanged;
    if (!handler) throw new Error("onFileChanged handler was not registered");
    await act(async () => {
      await handler(batchFor("other.md"));
    });
    expectNoGlobalWork();
    // `other.md` is not open anywhere, so no cache drop; but a mounted embed of
    // it may exist in this pane, so the path-only embed invalidation is still
    // scheduled.
    expect(harness.invalidatedPaths).toEqual([]);
    expect(harness.bufferInvalidations).toEqual(["other.md"]);
  });

  it("schedules path-only embed invalidation for a non-active embedded target", async () => {
    await mount(tabA);
    const handler = harness.onFileChanged;
    if (!handler) throw new Error("onFileChanged handler was not registered");
    await act(async () => {
      await handler(batchFor("embedded.md"));
    });
    // The batch does not touch the active tab: no disk read, reload, preview
    // rebuild or drawing-cache clear. The targeted embed invalidation runs.
    expect(harness.bufferInvalidations).toEqual(["embedded.md"]);
    expectNoGlobalWork();
  });

  it("defers relevant batches while inactive and catches up once on activation", async () => {
    harness.paneActive = false;
    await mount(tabA);
    const handler = harness.onFileChanged;
    if (!handler) throw new Error("onFileChanged handler was not registered");
    await act(async () => {
      await handler(batchFor(tabA.path));
      await handler(batchFor(tabA.path));
      await handler(batchFor(tabA.path));
    });
    // No refetch/rebuild per batch while inactive.
    expectNoGlobalWork();

    // Activation through the leaf visibility event drains the coalesced
    // batches into exactly one reconcile.
    harness.paneActive = true;
    armRead();
    await becomeVisible();
    expect(harness.reads).toBe(1);
    expect(harness.drawingClears).toBe(1);
    expect(harness.widgetInvalidations).toBe(1);
    expect(harness.previewRebuilds).toBe(1);
    const resolveRead = harness.resolveRead;
    if (!resolveRead) throw new Error("disk read was not started");
    await act(async () => {
      resolveRead({ content: "changed on disk", rev: "r2" });
    });
    expect(harness.reloads).toBe(1);

    // A second activation signal has nothing left to catch up.
    await becomeVisible();
    expect(harness.reads).toBe(1);
    expect(harness.reloads).toBe(1);
    expect(harness.widgetInvalidations).toBe(1);
  });

  it("defers tree-changed widget invalidation while inactive", async () => {
    harness.paneActive = false;
    await mount(tabA);
    const onTreeChanged = harness.onVaultTreeChanged;
    if (!onTreeChanged) throw new Error("tree-changed handler missing");
    await act(async () => {
      onTreeChanged();
      onTreeChanged();
    });
    expect(harness.widgetInvalidations).toBe(0);
    expect(harness.previewRebuilds).toBe(0);

    harness.paneActive = true;
    await becomeVisible();
    expect(harness.widgetInvalidations).toBe(1);
    expect(harness.previewRebuilds).toBe(1);
    expect(harness.reads).toBe(0);
  });
});
