import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPinnedCommands,
  getPinnedCommands,
  setPinnedStorageAdapter,
  togglePinnedCommand,
} from "@workspace/commands/pure";
import {
  initWorkspacePins,
  type WorkspacePinsController,
} from "./workspacePins";

let controller: WorkspacePinsController | null = null;

afterEach(() => {
  controller?.dispose();
  controller = null;
  setPinnedStorageAdapter(null);
  clearPinnedCommands();
});

describe("workspace pinned-commands owner", () => {
  it("hydrates without persisting and persists live toggles", () => {
    const onPersist = vi.fn();
    controller = initWorkspacePins(["cmd-a"], onPersist);
    expect(getPinnedCommands()).toEqual(["cmd-a"]);
    expect(onPersist).not.toHaveBeenCalled();

    togglePinnedCommand("cmd-b");
    expect(getPinnedCommands()).toEqual(["cmd-a", "cmd-b"]);
    expect(onPersist).toHaveBeenLastCalledWith(["cmd-a", "cmd-b"]);
  });

  it("ignores post-dispose writes and starts the next vault clean", () => {
    const oldPersist = vi.fn();
    const old = initWorkspacePins(["old"], oldPersist);
    old.dispose();
    controller = null;

    togglePinnedCommand("late");
    clearPinnedCommands();
    expect(oldPersist).not.toHaveBeenCalled();
    expect(getPinnedCommands()).toEqual([]);

    const newPersist = vi.fn();
    controller = initWorkspacePins(["fresh"], newPersist);
    expect(getPinnedCommands()).toEqual(["fresh"]);
    togglePinnedCommand("fresh-2");
    expect(newPersist).toHaveBeenLastCalledWith(["fresh", "fresh-2"]);
    expect(oldPersist).not.toHaveBeenCalled();
  });
});
