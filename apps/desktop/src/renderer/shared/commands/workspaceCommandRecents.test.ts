import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentCommands,
  getRecentCommands,
  recordRecentCommand,
  setRecentStorageAdapter,
} from "@workspace/commands/pure";
import { initWorkspaceCommandRecents } from "./workspaceCommandRecents";

afterEach(() => {
  setRecentStorageAdapter(null);
  clearRecentCommands();
});

describe("workspace command recents adapter", () => {
  it("hydrates normalized history without persisting the seed", () => {
    const onPersist = vi.fn();

    initWorkspaceCommandRecents(
      ["workspace:quick-switcher", "unknown:command", "workspace:quick-switcher"],
      onPersist,
    );

    expect(getRecentCommands()).toEqual([
      "workspace:quick-switcher",
      "unknown:command",
    ]);
    expect(onPersist).not.toHaveBeenCalled();
  });

  it("persists promoted recents and clears through the adapter", () => {
    const onPersist = vi.fn();
    initWorkspaceCommandRecents(["a", "b"], onPersist);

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
    initWorkspaceCommandRecents(["vault-a", "other"], () => {});
    recordRecentCommand("vault-a-new");
    expect(getRecentCommands()).toEqual(["vault-a-new", "vault-a", "other"]);

    initWorkspaceCommandRecents(["vault-b"], () => {});
    expect(getRecentCommands()).toEqual(["vault-b"]);
  });

  it("caps hydrated history at one hundred entries", () => {
    const many = Array.from({ length: 120 }, (_, index) => `cmd-${index}`);
    initWorkspaceCommandRecents(many, () => {});

    expect(getRecentCommands()).toHaveLength(100);
    expect(getRecentCommands()[0]).toBe("cmd-0");
    expect(getRecentCommands()[99]).toBe("cmd-99");
  });
});
