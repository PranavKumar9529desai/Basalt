import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewStateRegistry } from "@workspace/views";
import {
  flushWorkspaceSaveNow,
  initWorkspaceSnapshot,
  withHydrationLock,
  workspacePersistence,
} from "./workspacePersistence";
import { useTemplateRecentsStore } from "../../features/templates";
import { useRecentsStore, useTabsStore } from "../../features/tabs";
import { useVaultTreeStore } from "../../features/vault";
import type { IDisposable } from "@workspace/utils";

const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => ({ success: true }));
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});
vi.mock("@workspace/commands", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/commands")>()),
    getPinnedCommands: () => ["command.pin"],
  };
});

describe("workspacePersistence", () => {
  let sub: IDisposable;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(hostCall).mockClear();
    sub = workspacePersistence.installSubscriptions();
    withHydrationLock(() => {
      initWorkspaceSnapshot();
      useVaultTreeStore.getState().setOpenFolders([]);
    });
  });

  afterEach(() => {
    sub.dispose();
    vi.useRealTimers();
  });

  it("assembles the snapshot from owner stores and coalesces updates", async () => {
    useVaultTreeStore.getState().setOpenFolders(["notes"]);
    useTabsStore.getState().openView("graph", {
      title: "Graph",
      viewState: { type: "graph", query: "tag:notes" },
      mode: "new-tab",
    });

    await vi.advanceTimersByTimeAsync(1000);

    expect(hostCall).toHaveBeenCalledTimes(1);
    expect(hostCall).toHaveBeenCalledWith("save_workspace_state", {
      immediate: false,
      file_view_states: [],
      snapshot: expect.objectContaining({
        version: 1,
        pinnedCommands: ["command.pin"],
        treeExpandedFolders: ["notes"],
        recentTemplates: expect.any(Array),
        recentFiles: expect.any(Array),
      }),
    });
  });

  it("hydrates owner stores without scheduling a save and upgrades durability on immediate flush", async () => {
    withHydrationLock(() => {
      initWorkspaceSnapshot({
        version: 1,
        recentTemplates: ["meeting.md", "daily.md"],
        recentFiles: ["notes/a.md"],
      });
    });

    await vi.advanceTimersByTimeAsync(1200);
    expect(hostCall).not.toHaveBeenCalled();

    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([
      "meeting.md",
      "daily.md",
    ]);
    expect(useRecentsStore.getState().paths).toEqual(["notes/a.md"]);

    useRecentsStore.getState().pushRecent("notes/b.md");
    await flushWorkspaceSaveNow({ immediate: false });
    expect(hostCall).toHaveBeenCalledTimes(1);
    expect(hostCall).toHaveBeenLastCalledWith(
      "save_workspace_state",
      expect.objectContaining({ immediate: false }),
    );

    // Immediate flush after an eventual flush still runs a durable commit.
    await flushWorkspaceSaveNow({ immediate: true });
    expect(hostCall).toHaveBeenCalledTimes(2);
    expect(hostCall).toHaveBeenLastCalledWith(
      "save_workspace_state",
      expect.objectContaining({ immediate: true }),
    );
  });

  it("batches queued file_view_states into save_workspace_state", async () => {
    workspacePersistence.queueFileViewState("notes/daily.md", {
      type: "markdown",
      scroll: { top: 42 },
    } as never);

    await flushWorkspaceSaveNow({ immediate: true });

    expect(hostCall).toHaveBeenCalledWith(
      "save_workspace_state",
      expect.objectContaining({
        immediate: true,
        file_view_states: [
          {
            path: "notes/daily.md",
            state: JSON.stringify({ type: "markdown", scroll: { top: 42 } }),
          },
        ],
      }),
    );
  });

  it("flushes immediate: true exactly once when file tabs are registered in viewStateRegistry", async () => {
    const tabId = useTabsStore.getState().openTab({
      path: "notes/open.md",
      viewType: "markdown",
    });
    const reg = viewStateRegistry.register(tabId, {
      getViewState: () => ({ type: "markdown", scroll: { top: 15 } }),
    });
    try {
      await flushWorkspaceSaveNow({ immediate: true });
      expect(hostCall).toHaveBeenCalledTimes(1);
      expect(hostCall).toHaveBeenLastCalledWith(
        "save_workspace_state",
        expect.objectContaining({
          immediate: true,
          file_view_states: [
            {
              path: "notes/open.md",
              state: JSON.stringify({ type: "markdown", scroll: { top: 15 } }),
            },
          ],
        }),
      );
    } finally {
      reg.dispose();
    }
  });
});
