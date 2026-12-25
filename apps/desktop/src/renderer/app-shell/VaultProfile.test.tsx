import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createCommandService } from "@workspace/commands";
import { createKeybindingService } from "@workspace/keybindings";
import { KeybindingProvider } from "@workspace/keybindings/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { switchVaultOrchestrated } from "../shared/session";
import { VaultProfile } from "./VaultProfile";

const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async (cmd) =>
      cmd === "list_vaults"
        ? [
            { id: "a", path: "/vaults/a", name: "vault-a", last_opened: 2 },
            { id: "b", path: "/vaults/b", name: "vault-b", last_opened: 1 },
          ]
        : [],
    );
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

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  queries: mockQueries(),
}));

vi.mock("@workspace/views", () => ({
  getViewEndpoints: () => ({ queries: mockQueries() }),
}));
vi.mock("@workspace/views/react", () => ({
  useViewServices: () => ({ vaultPath: "/vaults/a" }),
}));

vi.mock("../shared/session", () => ({
  switchVaultOrchestrated: vi.fn(async () => true),
}));

function renderProfile() {
  const commands = createCommandService();
  const keymap = createKeybindingService({ commands });
  const executeSpy = vi.spyOn(commands, "execute").mockReturnValue(true);
  render(
    <KeybindingProvider service={keymap}>
      <VaultProfile />
    </KeybindingProvider>,
  );
  return { commands, keymap, executeSpy };
}

describe("VaultProfile", () => {
  afterEach(cleanup);

  it("switches to the vault chosen from the menu", async () => {
    renderProfile();
    fireEvent.click(screen.getByRole("button", { name: /switch vault/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "vault-b" }));
    await waitFor(() =>
      expect(switchVaultOrchestrated).toHaveBeenCalledWith("/vaults/b"),
    );
  });

  it("routes vault management to the command palette", async () => {
    const { executeSpy } = renderProfile();
    fireEvent.click(screen.getByRole("button", { name: /switch vault/i }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /change vault/i }),
    );
    expect(executeSpy).toHaveBeenCalledWith(
      "command-palette:open",
      "vault:pick-and-set",
    );
  });
});
