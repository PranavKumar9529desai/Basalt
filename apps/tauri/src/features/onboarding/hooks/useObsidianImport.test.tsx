import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useOnboardingStore } from "../store";
import { useObsidianImport } from "./useObsidianImport";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const pendingStatus = {
  state: "pending",
  generation: 7,
  vault_path: "/vault",
  plan: {
    entries: [],
    counts: { app_settings: 1, vault_settings: 2, conflicts: 0, skipped: 0 },
  },
} as const;

describe("useObsidianImport", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset().mockResolvedValue(pendingStatus);
    useOnboardingStore.setState({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
  });

  it("waits for initial indexing to settle before planning", async () => {
    const onApplied = vi.fn();
    const { rerender } = renderHook(
      (props) => useObsidianImport(props),
      {
        initialProps: {
          vaultPath: "/vault",
          ready: true,
          bootIndexing: true,
          indexing: true,
          indexingComplete: false,
          onApplied,
        },
      },
    );

    expect(invoke).not.toHaveBeenCalled();

    rerender({
      vaultPath: "/vault",
      ready: true,
      bootIndexing: true,
      indexing: true,
      indexingComplete: true,
      onApplied,
    });

    await waitFor(() => expect(invoke).toHaveBeenCalledWith("plan_obsidian_import", { force: false }));
    expect(useOnboardingStore.getState().status).toEqual(pendingStatus);
  });

  it("does not re-plan for the same vault after the gate settles", async () => {
    const onApplied = vi.fn();
    const { rerender } = renderHook(
      (props) => useObsidianImport(props),
      {
        initialProps: {
          vaultPath: "/vault",
          ready: true,
          bootIndexing: false,
          indexing: false,
          indexingComplete: false,
          onApplied,
        },
      },
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    rerender({
      vaultPath: "/vault",
      ready: true,
      bootIndexing: false,
      indexing: false,
      indexingComplete: true,
      onApplied,
    });
    await act(async () => Promise.resolve());

    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
