import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useIndexingStore, useVaultModalStore } from "./store";

describe("useVaultModalStore", () => {
  it("manages recovery and switcher modal visibility", () => {
    useVaultModalStore.getState().openRecovery("/path/to/note.md");
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(true);
    expect(useVaultModalStore.getState().recoveryPath).toBe(
      "/path/to/note.md",
    );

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
