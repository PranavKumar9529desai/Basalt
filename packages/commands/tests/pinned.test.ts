import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPinnedCommands,
  getPinnedCommands,
  isPinnedCommand,
  setPinnedCommands,
  setPinnedStorageAdapter,
  subscribePinnedCommands,
  togglePinnedCommand,
} from "../src/pinned";

afterEach(() => {
  setPinnedStorageAdapter(null);
  clearPinnedCommands();
});

describe("pinned commands store & subscription", () => {
  it("notifies listeners on toggle and set", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePinnedCommands(listener);

    togglePinnedCommand("cmd-1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPinnedCommands()).toEqual(["cmd-1"]);
    expect(isPinnedCommand("cmd-1")).toBe(true);

    togglePinnedCommand("cmd-1");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getPinnedCommands()).toEqual([]);
    expect(isPinnedCommand("cmd-1")).toBe(false);

    unsubscribe();
    setPinnedCommands(["cmd-2"]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("delegates to storage adapter and notifies on adapter change", () => {
    let mockStore: string[] = ["initial-1"];
    const adapter = {
      getPinned: () => mockStore,
      setPinned: (ids: string[]) => {
        mockStore = [...ids];
      },
    };

    const listener = vi.fn();
    const unsubscribe = subscribePinnedCommands(listener);

    setPinnedStorageAdapter(adapter);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPinnedCommands()).toEqual(["initial-1"]);

    togglePinnedCommand("initial-2");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(mockStore).toEqual(["initial-1", "initial-2"]);
    expect(getPinnedCommands()).toEqual(["initial-1", "initial-2"]);

    unsubscribe();
  });
});
