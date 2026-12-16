import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import type { BootResult } from "../features/vault";
import {
  clearAppRuntime,
  getAppRuntime,
} from "../shared/actions/appRuntimeRef";

const { mockQueries, invalidateMock } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
  invalidateMock: vi.fn(async () => {}),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    listen: vi.fn(() => Promise.resolve(() => {})),
    queries: mockQueries(),
    // The vault switch resolves endpoint tables from the boot transport
    // instead of the singleton query surface: keep the real tables but route
    // their queries through the same host-call mock.
    createEndpointTables: (
      transport: Parameters<typeof actual.createEndpointTables>[0],
    ) => ({
      ...actual.createEndpointTables(transport),
      queries: mockQueries(),
    }),
  };
});
vi.mock("@tanstack/react-router", async () => {
  return {
    useRouter: () => ({ invalidate: invalidateMock, navigate: vi.fn() }),
    useLoaderData: vi.fn(() => ({})),
  };
});
vi.mock("../features/vault", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../features/vault")>();
  type MutationsOptions = Parameters<typeof actual.useVaultMutations>[0];
  return {
    ...actual,
    useVaultMutations: (options: MutationsOptions) => ({
      isIndexing: false,
      status: null,
      pickAndSetVault: async () => {
        await options.onSwitchVault("/chosen/vault");
      },
      createNewVault: async () => true,
      getDefaultVaultParent: async () => null,
      pickVaultParent: async () => null,
    }),
  };
});

describe("<AppShell />", () => {
  const noVaultBoot: BootResult = {
    vault_path: null,
    note_count: 0,
    status: "no_vault",
    tree: [],
    settings: {},
    vault_settings: {},
    workspace: {
      version: 2,
    },
    timings: {},
    indexing: false,
  };

  it("renders VaultSplash when vault_path is null", () => {
    render(<AppShell boot={noVaultBoot} />);
    expect(screen.getByText("Open Existing Vault")).toBeInTheDocument();
  });

  it("invalidates the router when a vault is opened from the splash", async () => {
    invalidateMock.mockClear();
    render(<AppShell boot={noVaultBoot} />);

    fireEvent.click(
      screen.getByRole("button", { name: /open existing vault/i }),
    );

    // No WorkspaceHost is mounted on the splash, so the switch must carry
    // the router invalidator explicitly instead of reading it from a
    // runtime that does not exist yet.
    await waitFor(() => expect(invalidateMock).toHaveBeenCalled());
  });

  const vaultBoot: BootResult = {
    ...noVaultBoot,
    vault_path: "/vault",
    status: "loaded_cache",
    settings: { theme: "dark" },
    workspace: {
      version: 4,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [
          { id: "empty-1", type: "leaf", state: { type: "empty", state: {} } },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 280,
        children: [],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 300,
        children: [],
      },
      active: "empty-1",
    } as unknown as BootResult["workspace"],
  };

  it("disposes the app runtime when the workspace host unmounts", () => {
    try {
      const { container, unmount } = render(<AppShell boot={vaultBoot} />);
      expect(
        container.querySelector("[data-basalt-workspace-frame]"),
      ).not.toBeNull();
      expect(getAppRuntime()).not.toBeNull();
      expect(getAppRuntime()?.vaultPath).toBe("/vault");

      unmount();
      expect(getAppRuntime()).toBeNull();
    } finally {
      clearAppRuntime();
    }
  });

  it("keeps a live runtime after a StrictMode remount", () => {
    try {
      const { container, unmount } = render(
        <StrictMode>
          <AppShell boot={vaultBoot} />
        </StrictMode>,
      );
      expect(getAppRuntime()).not.toBeNull();
      expect(container.querySelector(".workspace-layout")).not.toBeNull();
      expect(screen.getByText("Go to file")).toBeInTheDocument();

      act(() => {
        getAppRuntime()!.workspace.getLeaf({
          viewType: "empty",
          split: true,
          direction: "horizontal",
        });
      });
      expect(screen.getAllByText("Go to file")).toHaveLength(2);

      unmount();
      expect(getAppRuntime()).toBeNull();
    } finally {
      clearAppRuntime();
    }
  });
});
