import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorController } from "../../features/editor";
import { getEditorControllerRegistry } from "../../features/editor";
import { leafTitle } from "./workspaceLeaves";
import {
  getTestWorkspace,
  openTabForTest,
  resetEmptyTestWorkspace,
} from "../commands/testUtils";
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
  return openTabForTest({ path });
}

function leafOf(id: string) {
  return getTestWorkspace().getLeafById(id)!;
}

describe("repointPaths", () => {
  beforeEach(() => {
    resetEmptyTestWorkspace();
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
    getEditorControllerRegistry()!.register(
      PANE,
      makeController(docs, events, active),
    );
    const tabId = openTab("old.md");
    const refreshTree = vi.fn(async () => {
      events.push("refresh");
    });

    await repointPaths(async () => {
      events.push("move");
      return [{ from: "old.md", to: "new.md" }] satisfies PathMove[];
    }, refreshTree);

    expect(events).toEqual([
      "flush:old.md",
      "move",
      "rekey:old.md->new.md",
      "refresh",
    ]);
    expect(refreshTree).toHaveBeenCalledTimes(1);
    expect(docs.has("new.md")).toBe(true);
    expect(docs.get("new.md")).toEqual(doc);
    const leaf = leafOf(tabId);
    expect(leaf.id).toBe(tabId);
    expect(leaf.state.path).toBe("new.md");
    expect(leafTitle(leaf)).toBe("new");
    getEditorControllerRegistry()?.unregister(PANE);
  });

  it("re-keys every descendant of a moved folder without pruning their tabs", async () => {
    const a = openTab("src/a.md");
    const b = openTab("src/nested/b.md");
    const c = openTab("other/c.md");
    const version = getTestWorkspace().getChangeVersion();
    const refreshTree = vi.fn().mockResolvedValue(undefined);

    await repointPaths(async () => [{ from: "src", to: "moved" }], refreshTree);

    expect(leafOf(a).state.path).toBe("moved/a.md");
    expect(leafOf(b).state.path).toBe("moved/nested/b.md");
    expect(leafOf(c).state.path).toBe("other/c.md");
    expect(leafOf(a).id).toBe(a);
    expect(leafOf(b).id).toBe(b);
    expect(getTestWorkspace().getChangeVersion()).toBeGreaterThan(version);
    expect(refreshTree).toHaveBeenCalledTimes(1);
  });

  it("rewrites history entries so back-navigation never targets a dead path", async () => {
    const id = openTab("docs/a.md");
    const leaf = leafOf(id);
    leaf.setViewState(
      {
        state: {
          ...leaf.state,
          path: "docs/b.md",
          title: "b",
          history: [
            { path: "docs/a.md", title: "a", viewType: "markdown" },
            { path: "docs/b.md", title: "b", viewType: "markdown" },
          ],
        },
      },
      { pushHistory: false },
    );

    await repointPaths(
      async () => [{ from: "docs/a.md", to: "notes/a.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const history =
      (leafOf(id).state.history as Array<{ path: string }>)?.map(
        (entry) => entry.path,
      ) ?? [];
    expect(history).toContain("notes/a.md");
    expect(history).not.toContain("docs/a.md");
    // The live LeafHistory stack (what back/forward walk) repoints too.
    const liveHistory = leafOf(id)
      .history.serialize()
      .entries.map((entry) => entry.path);
    expect(liveHistory).toContain("notes/a.md");
    expect(liveHistory).not.toContain("docs/a.md");
  });

  it("keeps a stable id so a recycled path opens a separate tab", async () => {
    const oldId = openTab("Untitled 4.md");
    const oldLeaf = leafOf(oldId);
    oldLeaf.setViewState(
      {
        state: {
          ...oldLeaf.state,
          history: [
            {
              path: "Untitled 4.md",
              title: "Untitled 4",
              viewType: "markdown",
            },
          ],
        },
      },
      { pushHistory: false },
    );
    await repointPaths(
      async () => [{ from: "Untitled 4.md", to: "new temp file.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const newId = openTab("Untitled 4.md");
    expect(newId).not.toBe(oldId);
    expect(leafOf(newId).state.path).toBe("Untitled 4.md");
    expect(leafOf(oldId).state.path).toBe("new temp file.md");
    expect(
      (leafOf(oldId).state.history as Array<{ path: string }>).at(-1)?.path,
    ).toBe("new temp file.md");
  });

  it("does not bump the version when no tab matches a move", async () => {
    const id = openTab("unrelated.md");
    const version = getTestWorkspace().getChangeVersion();

    await repointPaths(
      async () => [{ from: "gone.md", to: "new.md" }],
      vi.fn().mockResolvedValue(undefined),
    );

    expect(getTestWorkspace().getChangeVersion()).toBe(version);
    expect(leafOf(id).state.path).toBe("unrelated.md");
  });

  it("repoints folder:// tabs and history entries when a folder is renamed or moved", async () => {
    openTab("keep.md");
    const id = openTab("folder://projects");
    const leaf = leafOf(id);
    leaf.setViewState(
      {
        state: {
          ...leaf.state,
          path: "folder://projects/sub",
          title: "sub",
          history: [
            {
              path: "folder://projects",
              title: "projects",
              viewType: "folder",
            },
            { path: "folder://projects/sub", title: "sub", viewType: "folder" },
          ],
        },
      },
      { pushHistory: false },
    );

    await repointPaths(
      async () => [{ from: "projects", to: "archive/projects" }],
      vi.fn().mockResolvedValue(undefined),
    );

    const updated = leafOf(id);
    expect(updated.state.path).toBe("folder://archive/projects/sub");
    expect(leafTitle(updated)).toBe("sub");
    expect(
      (updated.state.history as Array<{ path: string }>).map((e) => e.path),
    ).toEqual(["folder://archive/projects", "folder://archive/projects/sub"]);
  });
});
