import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "./WorkspaceShell";
import type { BootResult } from "../features/vault";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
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
