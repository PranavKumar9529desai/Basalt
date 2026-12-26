import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentCommands,
  getRecentCommands,
  recordRecentCommand,
  setRecentStorageAdapter,
} from "@workspace/commands/pure";
import { initWorkspaceCommandRecents } from "./workspaceCommandRecents";
import type { WorkspaceCommandRecentsController } from "./workspaceCommandRecents";

let controller: WorkspaceCommandRecentsController | null = null;

afterEach(() => {
  controller?.dispose();
  controller = null;
  setRecentStorageAdapter(null);
  clearRecentCommands();
});

describe("workspace command recents adapter", () => {
  it("hydrates normalized history without persisting the seed", () => {
    const onPersist = vi.fn();
    controller = initWorkspaceCommandRecents(
      ["workspace:quick-switcher", "unknown:command", "workspace:quick-switcher"],
      onPersist,
    );

    expect(getRecentCommands()).toEqual([
      "workspace:quick-switcher",
      "unknown:command",
    ]);
    expect(onPersist).not.toHaveBeenCalled();
  });

  it("persists promoted recents and clears through the runtime-owned store", () => {
    const onPersist = vi.fn();
    controller = initWorkspaceCommandRecents(["a", "b"], onPersist);

    recordRecentCommand("c");
    expect(getRecentCommands()).toEqual(["c", "a", "b"]);
    expect(onPersist).toHaveBeenLastCalledWith(["c", "a", "b"]);

    recordRecentCommand("a");
    expect(getRecentCommands()).toEqual(["a", "c", "b"]);
    expect(onPersist).toHaveBeenLastCalledWith(["a", "c", "b"]);

    clearRecentCommands();
    expect(getRecentCommands()).toEqual([]);
    expect(onPersist).toHaveBeenLastCalledWith([]);
  });

  it("replaces the previous vault's history on re-initialization", () => {
    const first = initWorkspaceCommandRecents(["vault-a", "other"], () => {});
    recordRecentCommand("vault-a-new");
    expect(getRecentCommands()).toEqual(["vault-a-new", "vault-a", "other"]);

    first.dispose();
    controller = initWorkspaceCommandRecents(["vault-b"], () => {});
    expect(getRecentCommands()).toEqual(["vault-b"]);
  });

  it("caps hydrated history at one hundred entries", () => {
    const many = Array.from({ length: 120 }, (_, index) => `cmd-${index}`);
    controller = initWorkspaceCommandRecents(many, () => {});

    expect(getRecentCommands()).toHaveLength(100);
    expect(getRecentCommands()[0]).toBe("cmd-0");
    expect(getRecentCommands()[99]).toBe("cmd-99");
  });

  it("ignores writes after dispose and starts clean without old callbacks", () => {
    const oldPersist = vi.fn();
    const old = initWorkspaceCommandRecents(["old-vault"], oldPersist);
    old.dispose();
    controller = null;

    recordRecentCommand("late-command");
    clearRecentCommands();
    expect(oldPersist).not.toHaveBeenCalled();
    expect(getRecentCommands()).toEqual([]);

    const newPersist = vi.fn();
    controller = initWorkspaceCommandRecents(["new-vault"], newPersist);
    expect(getRecentCommands()).toEqual(["new-vault"]);
    recordRecentCommand("new-vault-next");
    expect(newPersist).toHaveBeenLastCalledWith([
      "new-vault-next",
      "new-vault",
    ]);
    expect(oldPersist).not.toHaveBeenCalled();
  });
});
