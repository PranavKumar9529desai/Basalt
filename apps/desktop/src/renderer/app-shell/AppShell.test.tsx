import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getViewServices, installViewServices } from "@workspace/views";
import { AppShell } from "./AppShell";
import type { BootResult } from "../features/vault";
import {
  clearAppRuntime,
  getAppRuntime,
} from "../shared/actions/appRuntimeRef";

const { mockQueries, invalidateMock, dialogMock } = vi.hoisted(() => ({
  dialogMock: vi.fn(async () => ({ ok: true, value: "/chosen/vault" })),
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
    ) => {
      const tables = actual.createEndpointTables(transport);
      return {
        ...tables,
        queries: mockQueries(),
        hostCommands: {
          ...tables.hostCommands,
          open_vault_dialog: dialogMock,
        },
      };
    },
  };
});
vi.mock("@tanstack/react-router", async () => {
  return {
    useRouter: () => ({ invalidate: invalidateMock, navigate: vi.fn() }),
    useLoaderData: vi.fn(() => ({})),
  };
});

describe("<AppShell />", () => {
  beforeEach(() => {
    installViewServices(null);
    clearAppRuntime();
    dialogMock.mockReset();
    dialogMock.mockResolvedValue({ ok: true, value: "/chosen/vault" });
  });

  afterEach(() => {
    cleanup();
    installViewServices(null);
    clearAppRuntime();
  });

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
    expect(getViewServices()).toBe(null);
    render(<AppShell boot={noVaultBoot} />);
    expect(screen.getByText("Open Existing Vault")).toBeInTheDocument();
  });

  it("opens a vault from the splash with no view services installed", async () => {
    expect(getViewServices()).toBe(null);
    invalidateMock.mockClear();
    render(<AppShell boot={noVaultBoot} />);

    fireEvent.click(
      screen.getByRole("button", { name: /open existing vault/i }),
    );

    // The splash has no WorkspaceHost/AppRuntime, so pickAndSetVault must run
    // on session endpoints and carry the router invalidator explicitly.
    await waitFor(() => expect(invalidateMock).toHaveBeenCalled());
    expect(dialogMock).toHaveBeenCalledWith();
    expect(getAppRuntime()).toBe(null);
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
