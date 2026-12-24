import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentCommands,
  getRecentCommands,
  normalizeRecentCommands,
  recordRecentCommand,
  setRecentCommands,
  setRecentStorageAdapter,
  subscribeRecentCommands,
} from "../src/recents";
import { useRecentCommands } from "../src/react";

afterEach(() => {
  setRecentStorageAdapter(null);
  clearRecentCommands();
});

describe("recent commands", () => {
  it("moves duplicates to the front and retains only the newest hundred", () => {
    for (let index = 0; index < 105; index++) {
      recordRecentCommand(`command-${index}`);
    }
    recordRecentCommand("command-80");

    expect(getRecentCommands()).toHaveLength(100);
    expect(getRecentCommands()[0]).toBe("command-80");
    expect(getRecentCommands()).not.toContain("command-0");
    expect(getRecentCommands()).not.toContain("command-4");
    expect(getRecentCommands()).toContain("command-5");
  });

  it("dedupes, bounds, and preserves order through setRecentCommands", () => {
    setRecentCommands(["a", "b", "a", "c", ...Array.from({ length: 120 }, (_, i) => `extra-${i}`)]);

    expect(getRecentCommands().slice(0, 3)).toEqual(["a", "b", "c"]);
    expect(getRecentCommands()).toHaveLength(100);
    expect(normalizeRecentCommands(["x", "x", "y"])).toEqual(["x", "y"]);
  });

  it("clears the history and notifies subscribers", () => {
    recordRecentCommand("cmd-1");
    const listener = vi.fn();
    const unsubscribe = subscribeRecentCommands(listener);

    clearRecentCommands();

    expect(getRecentCommands()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("delegates reads and writes to the active storage adapter", () => {
    let stored: string[] = ["initial-1", "initial-2"];
    const adapter = {
      getRecent: () => stored,
      setRecent: (ids: string[]) => {
        stored = [...ids];
      },
    };
    const listener = vi.fn();
    const unsubscribe = subscribeRecentCommands(listener);

    setRecentStorageAdapter(adapter);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getRecentCommands()).toEqual(["initial-1", "initial-2"]);

    recordRecentCommand("initial-2");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(stored).toEqual(["initial-2", "initial-1"]);
    expect(getRecentCommands()).toEqual(["initial-2", "initial-1"]);

    clearRecentCommands();
    expect(stored).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });

  it("offers a stable hook snapshot over the store", () => {
    setRecentCommands(["a", "b"]);
    expect(useRecentCommands).toBeTypeOf("function");
    expect(getRecentCommands()).toBe(getRecentCommands());
  });
});
