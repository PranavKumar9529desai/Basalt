import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorController } from "../../features/editor";
import { editorControllerRegistry } from "../../features/editor";
import { useTabsStore } from "../../features/tabs";
import { repointPaths, type PathMove } from "./repointPaths";

vi.mock("@workspace/views", () => ({
  viewRegistry: {
    viewTypeForPath: () => "markdown",
    getBySide: () => [],
    get: () => undefined,
    getAll: () => [],
    register: vi.fn(),
    unregister: vi.fn(),
  },
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
}));

const PANE = "pane-repoint-test";

interface FakeDoc {
  text: string;
  revision: number;
  cursor: number;
  history: number;
}

function makeController(
  docs: Map<string, FakeDoc>,
  events: string[],
  active: { path: string },
): EditorController {
  return {
    getAppliedDocPath: () => active.path,
    activeTab: () => ({ id: "t-active", path: active.path }),
    getView: () => ({ hasFocus: false }),
    getDirtyDocPaths: () => [...docs.keys()],
    isPathDirty: (path: string) => docs.has(path),
    executeSave: async (path: string) => {
      events.push(`flush:${path}`);
    },
    renameDoc: (from: string, to: string) => {
      events.push(`rekey:${from}->${to}`);
      const doc = docs.get(from);
      if (doc) {
        docs.delete(from);
        docs.set(to, doc);
      }
      if (active.path === from) active.path = to;
    },
    hasDocForPath: (path: string) => docs.has(path),
    getLoadedDocTextForPath: (path: string) => docs.get(path)?.text,
    getDocRevision: (path: string) => docs.get(path)?.revision ?? 0,
    resolveDocKey: (path: string) =>
      path === "old.md" && docs.has("new.md") ? "new.md" : path,
  } as unknown as EditorController;
}

function openTab(path: string): string {
  return useTabsStore.getState().openTab({ path });
}

describe("repointPaths", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
  });

  it("flushes dirty bytes, moves on disk, re-keys the document, then refreshes once", async () => {
    const events: string[] = [];
    const doc: FakeDoc = {
      text: "draft with unsaved bytes",
      revision: 7,
      cursor: 12,
      history: 3,
    };
    const docs = new Map<string, FakeDoc>([["old.md", doc]]);
    const active = { path: "old.md" };
    editorControllerRegistry.register(
      PANE,
      makeController(docs, events, active),
    );
    const tabId = openTab("old.md");
    const refreshTree = vi.fn(async () => {
      events.push("refresh");
    });

    await repointPaths(
      async () => {
        events.push("move");
        return [{ from: "old.md", to: "new.md" }] satisfies PathMove[];
      },
      refreshTree,
    );

    expect(events).toEqual([
      "flush:old.md",
      "move",
      "rekey:old.md->new.md",
      "refresh",
    ]);
    expect(refreshTree).toHaveBeenCalledTimes(1);
    expect(docs.has("new.md")).toBe(true);
    expect(docs.get("new.md")).toEqual(doc);
    const tab = useTabsStore.getState().tabs[tabId];
    expect(tab.id).toBe(tabId);
    expect(tab.path).toBe("new.md");
    expect(tab.title).toBe("new");
    editorControllerRegistry.unregister(PANE);
  });

  it("re-keys every descendant of a moved folder without pruning their tabs", async () => {
    const a = openTab("src/a.md");
    const b = openTab("src/nested/b.md");
    const c = openTab("other/c.md");
    const version = useTabsStore.getState().persistVersion;
    const refreshTree = vi.fn().mockResolvedValue(undefined);

    await repointPaths(async () => [{ from: "src", to: "moved" }], refreshTree);

    const tabs = useTabsStore.getState().tabs;
    expect(tabs[a].path).toBe("moved/a.md");
    expect(tabs[b].path).toBe("moved/nested/b.md");
    expect(tabs[c].path).toBe("other/c.md");
    expect(tabs[a].id).toBe(a);
    expect(tabs[b].id).toBe(b);
    expect(useTabsStore.getState().persistVersion).toBe(version + 1);
    expect(refreshTree).toHaveBeenCalledTimes(1);
  });

  it("rewrites history entries so back-navigation never targets a dead path", async () => {
    const id = openTab("docs/a.md");
    useTabsStore.getState().navigateActiveTab({ path: "docs/b.md" });

    await repointPaths(
      async () => [{ from: "docs/a.md", to: "notes/a.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const history =
      useTabsStore.getState().tabs[id].history?.map((entry) => entry.path) ?? [];
    expect(history).toContain("notes/a.md");
    expect(history).not.toContain("docs/a.md");
  });

  it("keeps a stable id so a recycled path opens a separate tab", async () => {
    const oldId = openTab("Untitled 4.md");
    await repointPaths(
      async () => [{ from: "Untitled 4.md", to: "new temp file.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const newId = openTab("Untitled 4.md");
    const tabs = useTabsStore.getState().tabs;
    expect(newId).not.toBe(oldId);
    expect(tabs[newId].path).toBe("Untitled 4.md");
    expect(tabs[oldId].path).toBe("new temp file.md");
    expect(tabs[oldId].history?.at(-1)?.path).toBe("new temp file.md");
  });

  it("does not bump the version when no tab matches a move", async () => {
    const id = openTab("unrelated.md");
    const version = useTabsStore.getState().persistVersion;

    await repointPaths(
      async () => [{ from: "gone.md", to: "new.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    expect(useTabsStore.getState().persistVersion).toBe(version);
    expect(useTabsStore.getState().tabs[id].path).toBe("unrelated.md");
  });

  it("does not expose the raw tab path update on the store", () => {
    expect("updateTabPaths" in useTabsStore.getState()).toBe(false);
  });

  it("repoints folder:// tabs and history entries when a folder is renamed or moved", async () => {
    openTab("keep.md");
    const id = openTab("folder://projects");
    useTabsStore.getState().navigateActiveTab({ path: "folder://projects/sub" });

    await repointPaths(
      async () => [{ from: "projects", to: "archive/projects" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const tab = useTabsStore.getState().tabs[id];
    expect(tab.path).toBe("folder://archive/projects/sub");
    expect(tab.title).toBe("sub");
    expect(tab.history?.map((entry) => entry.path)).toEqual([
      "folder://archive/projects",
      "folder://archive/projects/sub",
    ]);
  });
});
