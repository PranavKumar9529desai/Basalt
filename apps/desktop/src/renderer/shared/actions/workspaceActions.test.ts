import { beforeEach, describe, expect, it, vi } from "vitest";
import { ViewRegistry } from "../app/ViewRegistry";
import { getAppRuntime } from "./appRuntimeRef";
import { useVaultTreeStore } from "../../features/vault";
import { reconcileRestoredTabs } from "../session/reconcileRestoredTabs";
import {
  getTestWorkspace,
  resetEmptyTestWorkspace,
} from "../commands/testUtils";
import { leafTitle } from "./workspaceLeaves";
import { openNote } from "./workspaceActions";

const { classifyEntryMock, getFileViewStateMock } = vi.hoisted(() => ({
  classifyEntryMock: vi.fn(async () => ({
    ok: true,
    value: { document: "markdown", content: "text" },
  })),
  getFileViewStateMock: vi.fn(async () => ({ ok: true, value: null })),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      classify_entry: classifyEntryMock,
      get_file_view_state: getFileViewStateMock,
    },
  };
});

vi.mock("../../features/editor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/editor")>();
  return {
    ...actual,
    getEditorControllerRegistry: () => ({ isPathDirty: () => false }),
    prefetchNote: vi.fn(async () => {}),
  };
});

const noop = () => null;

describe("workspaceActions folder:// navigation", () => {
  beforeEach(() => {
    resetEmptyTestWorkspace();
    classifyEntryMock.mockClear();
    getFileViewStateMock.mockClear();
    classifyEntryMock.mockImplementation(async () => ({
      ok: true,
      value: { document: "markdown", content: "text" },
    }));
    useVaultTreeStore.getState().setTreeNodes([
      {
        kind: "folder",
        name: "projects",
        path: "projects",
        depth: 0,
        childCount: 1,
      },
      {
        kind: "folder",
        name: "v1.0",
        path: "projects/v1.0",
        depth: 1,
        childCount: 0,
      },
      {
        kind: "file",
        name: "alpha.md",
        path: "projects/alpha.md",
        depth: 1,
        childCount: 0,
        leafKind: "markdown",
      },
    ]);
    const viewRegistry = new ViewRegistry();
    (getAppRuntime()!.app as { views: ViewRegistry }).views = viewRegistry;
    viewRegistry.register({
      type: "base",
      name: "Base",
      extensions: [".base"],
      dataMode: "text",
      component: noop,
    });
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      priority: "builtin",
      component: noop,
    });
  });

  it("opens folder:// in a folder tab, navigates subfolders in-place with history, and opens new tab on mode=tab", async () => {
    const tabId = await openNote("folder://projects");
    expect(tabId).toBeTruthy();
    const leaf = getTestWorkspace().getLeafById(tabId!);
    expect(leaf?.state.path).toBe("folder://projects");
    expect(leafTitle(leaf!)).toBe("projects");
    expect(leaf?.viewType).toBe("folder");

    // Open subfolder in a new tab first to ensure sourceTabId still navigates in-place
    const secondTabId = await openNote("projects/v1.0", { mode: "tab" });
    expect(secondTabId).not.toBe(tabId);
    const second = getTestWorkspace().getLeafById(secondTabId!);
    expect(second?.state.path).toBe("folder://projects/v1.0");
    expect(leafTitle(second!)).toBe("v1.0");
    expect(second?.viewType).toBe("folder");

    // In-place drill-down from the first tab stays in tabId and appends history
    const sameId = await openNote("folder://projects/v1.0", {
      mode: "current",
      sourceTabId: tabId!,
    });
    expect(sameId).toBe(tabId);
    const updated = getTestWorkspace().getLeafById(tabId!);
    expect(updated?.state.path).toBe("folder://projects/v1.0");
    expect(leafTitle(updated!)).toBe("v1.0");
    expect(updated?.history.serialize().entries.map((e) => e.path)).toEqual([
      "view://empty",
      "folder://projects",
      "folder://projects/v1.0",
    ]);
  });

  it("restores the folder view type and drops transient fields across folder -> file -> back", async () => {
    const tabId = await openNote("folder://projects");
    const leaf = getTestWorkspace().getLeafById(tabId!)!;
    await openNote("projects/alpha.md", {
      mode: "current",
      sourceTabId: tabId!,
      line: 12,
    });
    expect(leaf.viewType).toBe("markdown");
    expect(leaf.state.path).toBe("projects/alpha.md");
    expect(leaf.state.line).toBe(12);

    expect(leaf.goBack()).toBe(true);
    expect(leaf.viewType).toBe("folder");
    expect(leaf.state.path).toBe("folder://projects");
    expect(leaf.state.title).toBe("projects");
    expect(leaf.state.line).toBeUndefined();
    expect(leaf.state.subpath).toBeUndefined();

    expect(leaf.goForward()).toBe(true);
    expect(leaf.viewType).toBe("markdown");
    expect(leaf.state.path).toBe("projects/alpha.md");
    expect(leaf.state.line).toBeUndefined();
  });

  it("cancels an in-flight in-place open when the leaf navigates back first", async () => {
    const runtime = getAppRuntime()!;
    const app = runtime.app as {
      endpoints?: { queries: Record<string, unknown> };
    };
    const originalEndpoints = app.endpoints;
    let resolveClassify!: (value: {
      ok: boolean;
      value: { document: string; content: string };
    }) => void;
    app.endpoints = {
      queries: {
        classify_entry: () =>
          new Promise((resolve) => {
            resolveClassify = resolve;
          }),
      },
    };
    try {
      const tabId = await openNote("folder://projects");
      const leaf = getTestWorkspace().getLeafById(tabId!)!;
      const pending = openNote("projects/new-file.md", {
        mode: "current",
        sourceTabId: tabId!,
        line: 5,
      });
      await Promise.resolve();
      expect(typeof resolveClassify).toBe("function");
      expect(leaf.goBack()).toBe(true);
      expect(leaf.state.path).toBe("view://empty");
      resolveClassify({
        ok: true,
        value: { document: "markdown", content: "text" },
      });
      await expect(pending).resolves.toBeNull();
      expect(leaf.state.path).toBe("view://empty");
      expect(leaf.viewType).toBe("empty");
      expect(leaf.canGoForward()).toBe(true);
    } finally {
      app.endpoints = originalEndpoints;
    }
  });

  it("reconcileRestoredTabs keeps existing folder:// tabs and prunes deleted folders", () => {
    const workspace = getTestWorkspace();
    const kept = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
      newTab: true,
    });
    const gone = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://deleted", title: "deleted" },
      newTab: true,
    });

    reconcileRestoredTabs(useVaultTreeStore.getState().treeNodes);

    expect(workspace.getLeafById(kept.id)).not.toBeNull();
    expect(workspace.getLeafById(gone.id)).toBeNull();
  });
});
