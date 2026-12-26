import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPinnedCommands,
  createPinnedCommandsStore,
  getPinnedCommands,
  isPinnedCommand,
  setPinnedCommands,
  setPinnedStorageAdapter,
  subscribePinnedCommands,
  togglePinnedCommand,
  type PinnedCommandsStore,
} from "../src/pinned";

let store: PinnedCommandsStore | null = null;
let releaseAdapter: (() => void) | null = null;

function install(initial: readonly string[] = []): PinnedCommandsStore {
  store = createPinnedCommandsStore(initial);
  releaseAdapter = setPinnedStorageAdapter(store);
  return store;
}

afterEach(() => {
  releaseAdapter?.();
  releaseAdapter = null;
  store?.dispose();
  store = null;
});

describe("pinned commands store & subscription", () => {
  it("notifies listeners on toggle and set", () => {
    install();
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
    clearPinnedCommands();
    expect(getPinnedCommands()).toEqual([]);
  });

  it("delegates to installed storage adapter and clears on release", () => {
    const listener = vi.fn();
    store = createPinnedCommandsStore(["initial-1"]);
    releaseAdapter = setPinnedStorageAdapter(store);
    const unsubscribe = subscribePinnedCommands(listener);

    expect(getPinnedCommands()).toEqual(["initial-1"]);

    togglePinnedCommand("initial-2");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getPinned()).toEqual(["initial-1", "initial-2"]);
    expect(getPinnedCommands()).toEqual(["initial-1", "initial-2"]);

    releaseAdapter();
    expect(getPinnedCommands()).toEqual([]);
    togglePinnedCommand("after-release");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
