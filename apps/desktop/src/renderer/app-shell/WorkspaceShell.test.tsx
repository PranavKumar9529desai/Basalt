import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "./WorkspaceShell";
import type { BootResult } from "../features/vault";
const { mockQueries } = vi.hoisted(() => ({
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
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    listen: vi.fn(() => Promise.resolve(() => {})),
    queries: mockQueries(),
  };
});
vi.mock("@tanstack/react-router", async () => {
  return {
    useRouter: () => ({ invalidate: vi.fn(), navigate: vi.fn() }),
    useLoaderData: vi.fn(() => ({})),
  };
});

describe("<WorkspaceShell />", () => {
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
    render(<WorkspaceShell boot={noVaultBoot} />);
    expect(screen.getByText("Open Existing Vault")).toBeInTheDocument();
  });
});
