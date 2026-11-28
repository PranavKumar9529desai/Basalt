import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as CommandsModule from "@workspace/commands";
import { invoke } from "@workspace/platform";

import {
  flushWorkspaceSaveNow,
  initWorkspaceSnapshot,
  withHydrationLock,
} from "./workspacePersistence";
import { useGraphPersistedStatesStore } from "../../features/graph";
import { useTemplatePickerStore } from "../../features/templates";
import { useRecentsStore } from "../../features/tabs";
import { useVaultTreeStore } from "../../features/vault";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(() => Promise.resolve()),
}));
vi.mock("@workspace/commands", async (importOriginal) => {
  const actual = await importOriginal<typeof CommandsModule>();
  return {
    ...actual,
    getPinnedCommands: () => ["command.pin"],
  };
});

describe("workspace snapshot persistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(invoke).mockClear();
    withHydrationLock(() => {
      initWorkspaceSnapshot();
      useVaultTreeStore.getState().setOpenFolders([]);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("assembles the snapshot from owner stores and coalesces updates", async () => {
    useVaultTreeStore.getState().setOpenFolders(["notes"]);
    useGraphPersistedStatesStore.getState().setPersistedState("graph://notes", {
      query: "tag:notes",
      local: false,
      localDepth: 2,
      localRoot: null,
      showOrphans: true,
      showFolders: false,
      showAttach: false,
      colorGroups: [],
      controlsOpen: true,
      camera: { scale: 1, ox: 0, oy: 0 },
    });

    await vi.advanceTimersByTimeAsync(1000);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("save_workspace_snapshot", {
      immediate: false,
      snapshot: expect.objectContaining({
        version: 1,
        pinnedCommands: ["command.pin"],
        treeExpandedFolders: ["notes"],
        graphStates: expect.objectContaining({
          "graph://notes": expect.objectContaining({ query: "tag:notes" }),
        }),
        recentTemplates: expect.any(Array),
        recentFiles: expect.any(Array),
      }),
    });
  });

  it("initializes owner stores from a snapshot", () => {
    initWorkspaceSnapshot({
      version: 1,
      recentTemplates: ["meeting.md", "daily.md"],
      recentFiles: ["a.md", "b.md"],
      graphStates: {
        "graph://notes": {
          query: "tag:notes",
          local: false,
          localDepth: 1,
          localRoot: null,
          showOrphans: true,
          showFolders: false,
          showAttach: false,
          colorGroups: [],
          controlsOpen: false,
        },
      },
    });
    expect(useTemplatePickerStore.getState().recentTemplates).toEqual([
      "meeting.md",
      "daily.md",
    ]);
    expect(useRecentsStore.getState().paths).toEqual(["a.md", "b.md"]);
    expect(
      useGraphPersistedStatesStore
        .getState()
        .getPersistedState("graph://notes")?.query,
    ).toBe("tag:notes");
  });

  it("produces no write-back while hydrating owner stores", async () => {
    withHydrationLock(() => {
      initWorkspaceSnapshot({
        version: 1,
        treeExpandedFolders: ["hydrated"],
        recentFiles: ["a.md"],
      });
      useVaultTreeStore.getState().setOpenFolders(["hydrated"]);
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(invoke).not.toHaveBeenCalled();

    const verdict = await flushWorkspaceSaveNow();
    expect(verdict.status).toBe("durable");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("save_workspace_snapshot", {
      immediate: false,
      snapshot: expect.objectContaining({
        treeExpandedFolders: ["hydrated"],
        recentFiles: ["a.md"],
      }),
    });
  });
});
