import { beforeEach, describe, expect, it, vi } from "vitest";
import { viewRegistry } from "@workspace/views";
import { useTabsStore } from "../../features/tabs";
import { useVaultTreeStore } from "../../features/vault";
import { reconcileRestoredTabs } from "../session/reconcileRestoredTabs";
import { openNote } from "./workspaceActions";

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      classify_entry: vi.fn(async () => ({
        ok: true,
        value: { document: "markdown", content: "text" },
      })),
      get_file_view_state: vi.fn(async () => ({ ok: true, value: null })),
    },
  };
});

vi.mock("../../features/editor", () => ({
  editorControllerRegistry: { isPathDirty: () => false },
  prefetchNote: vi.fn(async () => {}),
}));

const noop = () => null;

describe("workspaceActions folder:// navigation", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
    useVaultTreeStore.getState().setTreeNodes([
      { kind: "folder", name: "projects", path: "projects", depth: 0, childCount: 1 },
      { kind: "folder", name: "v1.0", path: "projects/v1.0", depth: 1, childCount: 0 },
      { kind: "file", name: "alpha.md", path: "projects/alpha.md", depth: 1, childCount: 0 },
    ]);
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
    expect(useTabsStore.getState().tabs[tabId!]).toMatchObject({
      path: "folder://projects",
      title: "projects",
      viewType: "folder",
    });

    // Open subfolder in a new tab first to ensure sourceTabId still navigates in-place
    const secondTabId = await openNote("projects/v1.0", { mode: "tab" });
    expect(secondTabId).not.toBe(tabId);
    expect(useTabsStore.getState().tabs[secondTabId!]).toMatchObject({
      path: "folder://projects/v1.0",
      title: "v1.0",
      viewType: "folder",
    });

    // In-place drill-down from the first tab stays in tabId and appends history
    const sameId = await openNote("folder://projects/v1.0", {
      mode: "current",
      sourceTabId: tabId!,
    });
    expect(sameId).toBe(tabId);
    const updated = useTabsStore.getState().tabs[tabId!];
    expect(updated.path).toBe("folder://projects/v1.0");
    expect(updated.title).toBe("v1.0");
    expect(updated.history?.map((e) => e.path)).toEqual([
      "view://empty",
      "folder://projects",
      "folder://projects/v1.0",
    ]);
  });

  it("reconcileRestoredTabs keeps existing folder:// tabs and prunes deleted folders", () => {
    const kept = useTabsStore.getState().openTab({
      path: "folder://projects",
      title: "projects",
      viewType: "folder",
    });
    const gone = useTabsStore.getState().openTab({
      path: "folder://deleted",
      title: "deleted",
      viewType: "folder",
    });

    reconcileRestoredTabs(useVaultTreeStore.getState().treeNodes);

    expect(useTabsStore.getState().tabs[kept]).toBeDefined();
    expect(useTabsStore.getState().tabs[gone]).toBeUndefined();
  });
});
