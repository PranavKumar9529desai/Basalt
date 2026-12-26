import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentCommands,
  createRecentCommandsStore,
  getRecentCommands,
  normalizeRecentCommands,
  recordRecentCommand,
  setRecentCommands,
  setRecentStorageAdapter,
  subscribeRecentCommands,
  type RecentCommandsStore,
} from "../src/recents";

let store: RecentCommandsStore | null = null;
let releaseAdapter: (() => void) | null = null;

function install(initial: readonly string[] = []): RecentCommandsStore {
  store = createRecentCommandsStore(initial);
  releaseAdapter = setRecentStorageAdapter(store);
  return store;
}

afterEach(() => {
  releaseAdapter?.();
  releaseAdapter = null;
  store?.dispose();
  store = null;
});

describe("recent commands", () => {
  it("moves duplicates to the front and retains only the newest hundred", () => {
    install();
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
    install();
    setRecentCommands(["a", "b", "a", "c", ...Array.from({ length: 120 }, (_, i) => `extra-${i}`)]);

    expect(getRecentCommands().slice(0, 3)).toEqual(["a", "b", "c"]);
    expect(getRecentCommands()).toHaveLength(100);
    expect(normalizeRecentCommands(["x", "x", "y"])).toEqual(["x", "y"]);
  });

  it("clears the history and notifies subscribers", () => {
    install();
    recordRecentCommand("cmd-1");
    const listener = vi.fn();
    const unsubscribe = subscribeRecentCommands(listener);

    clearRecentCommands();

    expect(getRecentCommands()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("delegates reads and writes to the active storage adapter and clears on release", () => {
    const listener = vi.fn();
    store = createRecentCommandsStore(["initial-1", "initial-2"]);
    releaseAdapter = setRecentStorageAdapter(store);
    const unsubscribe = subscribeRecentCommands(listener);

    expect(getRecentCommands()).toEqual(["initial-1", "initial-2"]);

    recordRecentCommand("initial-2");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getRecent()).toEqual(["initial-2", "initial-1"]);
    expect(getRecentCommands()).toEqual(["initial-2", "initial-1"]);

    clearRecentCommands();
    expect(store.getRecent()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);

    releaseAdapter();
    expect(getRecentCommands()).toEqual([]);
    recordRecentCommand("after-release");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("offers a stable snapshot over the active owner store", () => {
    install();
    setRecentCommands(["a", "b"]);
    expect(getRecentCommands()).toBe(getRecentCommands());
  });
});
