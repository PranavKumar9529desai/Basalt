import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";

import { useOnboardingStore } from "../store";
import { useObsidianImport } from "./useObsidianImport";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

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
    vi.mocked(hostCall).mockReset().mockResolvedValue(pendingStatus);
    installViewServices({
      endpoints: { queries: mockQueries(), hostCommands: {}, bulk: {} },
    } as unknown as ViewServices);
    useOnboardingStore.setState({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
  });

  afterEach(() => installViewServices(null));

  it("waits for initial indexing to settle before planning", async () => {
    const onApplied = vi.fn();
    const { rerender } = renderHook((props) => useObsidianImport(props), {
      initialProps: {
        vaultPath: "/vault",
        ready: true,
        indexingSettled: false,
        onApplied,
      },
    });

    expect(hostCall).not.toHaveBeenCalled();

    rerender({
      vaultPath: "/vault",
      ready: true,
      indexingSettled: true,
      onApplied,
    });

    await waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("plan_obsidian_import", {
        force: false,
      }),
    );
    expect(useOnboardingStore.getState().status).toEqual(pendingStatus);
  });

  it("does not re-plan for the same vault after the gate settles", async () => {
    const onApplied = vi.fn();
    const { rerender } = renderHook((props) => useObsidianImport(props), {
      initialProps: {
        vaultPath: "/vault",
        ready: true,
        indexingSettled: true,
        onApplied,
      },
    });
    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(1));

    rerender({
      vaultPath: "/vault",
      ready: true,
      indexingSettled: true,
      onApplied,
    });
    await act(async () => Promise.resolve());

    expect(hostCall).toHaveBeenCalledTimes(1);
  });
});
