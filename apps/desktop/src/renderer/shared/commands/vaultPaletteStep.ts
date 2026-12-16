import { resolveIcon } from "@workspace/ui/components/icons";
import { createElement } from "react";
import { expectSuccess } from "@workspace/platform";
import { getBootEndpoints } from "../session/bootTransport";
import type {
  CommandPaletteOption,
  CommandPaletteStep,
} from "@workspace/commands";
import type { VaultRegistryEntry } from "../../features/vault";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { switchVaultOrchestrated } from "../session";

export async function listVaultsSortedByRecents(): Promise<
  VaultRegistryEntry[]
> {
  try {
    const endpoints = getAppRuntime()?.app?.endpoints ?? getBootEndpoints();
    const list = (await endpoints.queries.list_vaults().then(expectSuccess)).map(
      (vault) => ({
        ...vault,
        last_opened: Number(vault.last_opened),
      }),
    );
    return [...list].sort(
      (a, b) => (b.last_opened ?? 0) - (a.last_opened ?? 0),
    );
  } catch (err) {
    console.error("[vaultPaletteStep] Failed to list vaults:", err);
    return [];
  }
}

export async function switchVault(path: string): Promise<boolean> {
  return switchVaultOrchestrated(path);
}

export async function pickAndSetVault(): Promise<boolean> {
  const endpoints = getAppRuntime()?.app?.endpoints ?? getBootEndpoints();
  const chosen = expectSuccess(await endpoints.hostCommands.open_vault_dialog());
  if (!chosen) return false;
  return switchVault(chosen);
}

export function createVaultPaletteStep(): CommandPaletteStep {
  return {
    id: "vault:change",
    title: "Change Vault",
    placeholder: "Select a vault to open...",
    emptyText: "No vaults found.",
    loadItems: async () => {
      const vaults = await listVaultsSortedByRecents();
      const activeVaultPath = getAppRuntime()?.vaultPath ?? null;
      const options: CommandPaletteOption[] = vaults.map((vault) => ({
        id: vault.id || vault.path,
        name: vault.name,
        category: vault.path,
        badge: vault.path === activeVaultPath ? "active" : undefined,
        isRecent: true,
        icon: createElement(resolveIcon("folder")!, { size: 16 }),
        // Same no-op guard as the modal: re-selecting the active vault would
        // run a full pre-drain + cache reload for nothing.
        onSelect: () => {
          if (vault.path === activeVaultPath) return;
          void switchVault(vault.path);
        },
      }));

      options.push({
        id: "vault:browse",
        name: "Open folder as vault…",
        category: "Browse local file system",
        icon: createElement(resolveIcon("folder-plus")!, { size: 16 }),
        onSelect: () =>
          void pickAndSetVault().catch((err) =>
            console.error("[vaultPaletteStep] Failed to open vault:", err),
          ),
      });

      return options;
    },
  };
}
