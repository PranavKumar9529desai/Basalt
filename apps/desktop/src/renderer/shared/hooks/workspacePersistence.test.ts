import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as CommandsModule from "@workspace/commands";
import { invoke } from "@workspace/platform";

import {
  initWorkspaceSnapshot,
  setWorkspaceGraphState,
  setWorkspaceTreeExpandedFolders,
} from "./workspacePersistence";
import { useTemplatePickerStore } from "../../features/templates";
import { useRecentsStore } from "../../features/tabs";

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
    initWorkspaceSnapshot();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces feature updates into one complete snapshot save", async () => {
    setWorkspaceTreeExpandedFolders(["notes"]);
    setWorkspaceGraphState("graph://notes", {
      query: "tag:notes",
      local: false,
      localDepth: 2,
      localRoot: null,
      showOrphans: true,
      showFolders: false,
      showAttach: false,
      colorMode: "single",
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

  it("initializes recent templates from snapshot", () => {
    initWorkspaceSnapshot({
      version: 1,
      recentTemplates: ["meeting.md", "daily.md"],
    });
    expect(useTemplatePickerStore.getState().recentTemplates).toEqual([
      "meeting.md",
      "daily.md",
    ]);
  });
  it("initializes recent files from snapshot and resets on empty", () => {
    initWorkspaceSnapshot({
      version: 1,
      recentFiles: ["a.md", "b.md"],
    });
    expect(useRecentsStore.getState().paths).toEqual(["a.md", "b.md"]);

    initWorkspaceSnapshot({
      version: 1,
      recentFiles: [],
    });
    expect(useRecentsStore.getState().paths).toEqual([]);
  });
});
