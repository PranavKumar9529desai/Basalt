import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandService } from "@workspace/commands";
import { useVaultUiStore } from "../features/vault";
import { switchVaultOrchestrated } from "../shared/session";
import { VaultProfile } from "./VaultProfile";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(async (cmd: string) =>
    cmd === "list_vaults"
      ? [
          { id: "a", path: "/vaults/a", name: "vault-a", last_opened: 2 },
          { id: "b", path: "/vaults/b", name: "vault-b", last_opened: 1 },
        ]
      : null,
  ),
}));

vi.mock("../shared/session", () => ({
  switchVaultOrchestrated: vi.fn(async () => true),
}));

vi.mock("@workspace/commands", () => ({
  commandService: { execute: vi.fn() },
}));

describe("VaultProfile", () => {
  beforeEach(() => {
    useVaultUiStore.setState({ vaultPath: "/vaults/a" });
  });

  afterEach(cleanup);

  it("switches to the vault chosen from the menu", async () => {
    render(<VaultProfile />);
    fireEvent.click(screen.getByRole("button", { name: /switch vault/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "vault-b" }));
    await waitFor(() =>
      expect(switchVaultOrchestrated).toHaveBeenCalledWith("/vaults/b"),
    );
  });

  it("routes vault management to the command palette", async () => {
    render(<VaultProfile />);
    fireEvent.click(screen.getByRole("button", { name: /switch vault/i }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /change vault/i }),
    );
    expect(commandService.execute).toHaveBeenCalledWith(
      "command-palette:open",
      "vault:pick-and-set",
    );
  });
});
