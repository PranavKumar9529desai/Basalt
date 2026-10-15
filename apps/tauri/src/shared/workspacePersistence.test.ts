import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import {
  initWorkspaceSnapshot,
  setWorkspaceGraphState,
  setWorkspaceTreeExpandedFolders,
} from "./workspacePersistence";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.resolve()),
}));
vi.mock("@workspace/commands", () => ({
  getPinnedCommands: () => ["command.pin"],
}));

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

    await vi.advanceTimersByTimeAsync(400);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("save_workspace_snapshot", {
      snapshot: expect.objectContaining({
        version: 1,
        pinnedCommands: ["command.pin"],
        treeExpandedFolders: ["notes"],
        graphStates: expect.objectContaining({
          "graph://notes": expect.objectContaining({ query: "tag:notes" }),
        }),
      }),
    });
  });
});
