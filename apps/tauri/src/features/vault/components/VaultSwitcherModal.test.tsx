import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { VaultSwitcherModal } from "./VaultSwitcherModal";

const mockInvalidate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({
    invalidate: mockInvalidate,
  }),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("VaultSwitcherModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockVaults = [
    {
      id: "v1",
      name: "Main Vault",
      path: "/home/user/vault1",
      last_opened: 1728000000,
    },
    {
      id: "v2",
      name: "Work Vault",
      path: "/home/user/vault2",
      last_opened: 1727000000,
    },
  ];

  it("lists registered vaults and flags active vault", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === "list_vaults") {
        return Promise.resolve(mockVaults);
      }
      return Promise.resolve(null);
    });

    render(
      <VaultSwitcherModal
        open={true}
        onOpenChange={vi.fn()}
        currentVaultPath="/home/user/vault1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Main Vault")).toBeDefined();
      expect(screen.getByText("Work Vault")).toBeDefined();
    });

    expect(screen.getByText("Active")).toBeDefined();
  });

  it("switches vault and invalidates router when clicked", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === "list_vaults") {
        return Promise.resolve(mockVaults);
      }
      if (cmd === "set_vault") {
        return Promise.resolve({} as unknown);
      }
      return Promise.resolve(null);
    });

    const onOpenChange = vi.fn();
    render(
      <VaultSwitcherModal
        open={true}
        onOpenChange={onOpenChange}
        currentVaultPath="/home/user/vault1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Work Vault")).toBeDefined();
    });

    fireEvent.click(screen.getByText("Work Vault"));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("set_vault", {
        path: "/home/user/vault2",
      });
      expect(mockInvalidate).toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("removes vault when delete button clicked", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === "list_vaults") {
        return Promise.resolve(mockVaults);
      }
      if (cmd === "remove_vault") {
        return Promise.resolve(true);
      }
      return Promise.resolve(null);
    });

    render(
      <VaultSwitcherModal
        open={true}
        onOpenChange={vi.fn()}
        currentVaultPath="/home/user/vault1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Work Vault")).toBeDefined();
    });

    const removeBtn = screen.getByRole("button", {
      name: "Remove Work Vault from list",
    });
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("remove_vault", { id: "v2" });
      expect(screen.queryByText("Work Vault")).toBeNull();
    });
  });
});
