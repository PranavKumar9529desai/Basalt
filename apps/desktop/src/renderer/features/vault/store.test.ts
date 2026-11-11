import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useIndexingStore,
  useVaultModalStore,
  useVaultTreeStore,
} from "./store";

describe("useVaultModalStore", () => {
  it("manages recovery and switcher modal visibility", () => {
    useVaultModalStore.getState().openRecovery("/path/to/note.md");
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(true);
    expect(useVaultModalStore.getState().recoveryPath).toBe("/path/to/note.md");

    useVaultModalStore.getState().closeRecovery();
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(false);
    expect(useVaultModalStore.getState().recoveryPath).toBeNull();

    useVaultModalStore.getState().openSwitcher();
    expect(useVaultModalStore.getState().isSwitcherOpen).toBe(true);

    useVaultModalStore.getState().closeSwitcher();
    expect(useVaultModalStore.getState().isSwitcherOpen).toBe(false);
  });
});

describe("useIndexingStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useIndexingStore.getState().reset();
  });

  afterEach(() => {
    useIndexingStore.getState().reset();
    vi.restoreAllMocks();
  });

  it("updates progress when indexing starts", () => {
    useIndexingStore.getState().setProgress({
      total: 100,
      indexed: 25,
      percentage: 25,
      phase: "parsing",
    });

    const state = useIndexingStore.getState();
    expect(state.isIndexing).toBe(true);
    expect(state.isComplete).toBe(false);
    expect(state.total).toBe(100);
    expect(state.indexed).toBe(25);
    expect(state.percentage).toBe(25);
  });

  it("auto-dismisses after 1.5s when progress reaches 100%", () => {
    useIndexingStore.getState().setProgress({
      total: 100,
      indexed: 100,
      percentage: 100,
      phase: "complete",
    });

    expect(useIndexingStore.getState().isComplete).toBe(true);
    expect(useIndexingStore.getState().isIndexing).toBe(true);

    vi.advanceTimersByTime(1499);
    expect(useIndexingStore.getState().isIndexing).toBe(true);

    vi.advanceTimersByTime(2);
    expect(useIndexingStore.getState().isIndexing).toBe(false);
    expect(useIndexingStore.getState().isComplete).toBe(false);
  });

  it("auto-dismisses after 1.5s on setComplete", () => {
    useIndexingStore.getState().setComplete({
      total: 50,
      duration_ms: 200,
    });

    const state = useIndexingStore.getState();
    expect(state.isComplete).toBe(true);
    expect(state.percentage).toBe(100);
    expect(state.indexed).toBe(50);

    vi.advanceTimersByTime(1500);
    expect(useIndexingStore.getState().isComplete).toBe(false);
  });

  it("opens the index gate immediately on setComplete, before the toast dismisses", () => {
    // `isIndexing` is the predicate the block-widget kernel reads before it
    // fetches. It must mean "the index is not usable yet" — never "the toast
    // is still up". A true → false transition here is what re-runs the
    // queries a cold-boot note mounted.
    useIndexingStore.getState().setProgress({
      total: 100,
      indexed: 40,
      percentage: 40,
      phase: "parsing",
    });
    const seen: Array<{ isIndexing: boolean; isComplete: boolean }> = [];
    const unsubscribe = useIndexingStore.subscribe((state) => {
      seen.push({
        isIndexing: state.isIndexing,
        isComplete: state.isComplete,
      });
    });

    useIndexingStore.getState().setComplete({ total: 100, duration_ms: 900 });

    const state = useIndexingStore.getState();
    expect(state.isIndexing).toBe(false);
    // The toast window is untouched by the gate.
    expect(state.isComplete).toBe(true);
    expect(seen).toEqual([{ isIndexing: false, isComplete: true }]);

    unsubscribe();
    vi.advanceTimersByTime(1500);
    expect(useIndexingStore.getState().isComplete).toBe(false);
  });

  it("dismisses immediately when dismiss() is called", () => {
    useIndexingStore.getState().setProgress({
      total: 100,
      indexed: 50,
      percentage: 50,
      phase: "parsing",
    });

    useIndexingStore.getState().dismiss();
    const state = useIndexingStore.getState();
    expect(state.isIndexing).toBe(false);
    expect(state.isComplete).toBe(false);
  });
});

describe("useVaultTreeStore", () => {
  beforeEach(() => {
    useVaultTreeStore.getState().resetTree();
  });

  it("keeps state identity when opening a folder whose ancestors are already open", () => {
    useVaultTreeStore.getState().openFolder("dir/nested");
    const opened = useVaultTreeStore.getState();
    expect([...opened.openFolders].sort()).toEqual(["dir", "dir/nested"]);

    useVaultTreeStore.getState().openFolder("dir/nested");
    expect(useVaultTreeStore.getState()).toBe(opened);
  });

  it("keeps state identity when setting the sort order it already has", () => {
    const before = useVaultTreeStore.getState();
    useVaultTreeStore.getState().setSortOrder(before.sortOrder);
    expect(useVaultTreeStore.getState()).toBe(before);
  });
});
