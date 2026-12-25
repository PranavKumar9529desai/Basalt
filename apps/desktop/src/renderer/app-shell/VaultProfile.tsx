import { Icon } from "@workspace/ui/components/icons";
import { sashBorder } from "@workspace/ui/components/sash";
import { useKeybindingService } from "@workspace/keybindings/react";
import { basename } from "@workspace/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { useRef, useState } from "react";
import { useVaultSwitcher } from "../features/vault";
import { useViewServices } from "@workspace/views/react";
import { switchVaultOrchestrated } from "../shared/session";

/**
 * Vault footer at the bottom of the left dock: a compact switcher menu over
 * the registered vaults, plus a settings action. Mirrors Obsidian 1.14's
 * `.workspace-sidedock-vault-profile` row. Opening another folder as a vault
 * runs through the command palette rather than a dedicated modal.
 */
export function VaultProfile() {
  const commands = useKeybindingService().getCommandService();
  const vaultPath = useViewServices().vaultPath;
  const [open, setOpen] = useState(false);
  const footerRef = useRef<HTMLDivElement>(null);
  const { vaults, isSwitching, switchVault } = useVaultSwitcher(
    open,
    switchVaultOrchestrated,
  );
  if (!vaultPath) return null;
  const name = basename(vaultPath);
  const current = vaults.find((vault) => vault.path === vaultPath);
  const others = vaults.filter((vault) => vault.path !== vaultPath);

  return (
    <div
      ref={footerRef}
      data-vault-profile=""
      className={`flex h-10 shrink-0 items-center justify-between gap-1 ${sashBorder("top")} bg-[var(--sat-surface-2)] px-2`}
    >
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <ToolbarIconButton
          label={vaultPath}
          ariaLabel={`Switch vault (${name})`}
          size="default"
          tooltipSide="top"
          className="h-8 min-w-0 flex-1 justify-start gap-2 px-2 hover:bg-[var(--sat-surface-3)]"
          icon={
            <>
              <Icon name="selector" size={14} stroke={2} />
              <span className="truncate sat-type-compact">{name}</span>
            </>
          }
          composeTrigger={(trigger) => (
            <DropdownMenuTrigger render={trigger} />
          )}
        />
        <DropdownMenuContent
          anchor={footerRef.current}
          side="right"
          align="end"
          sideOffset={6}
          className="w-56"
        >
          {current ? (
            <DropdownMenuItem
              onClick={() => setOpen(false)}
              className="gap-2 sat-type-compact"
            >
              <span className="min-w-0 flex-1 truncate">{current.name}</span>
              <Icon name="check" size={14} stroke={2} />
            </DropdownMenuItem>
          ) : null}
          {others.map((vault) => (
            <DropdownMenuItem
              key={vault.id}
              disabled={isSwitching}
              onClick={() => {
                setOpen(false);
                void switchVault(vault.path);
              }}
              className="sat-type-compact"
            >
              <span className="min-w-0 flex-1 truncate">{vault.name}</span>
            </DropdownMenuItem>
          ))}
          {vaults.length === 0 ? (
            <DropdownMenuItem disabled className="sat-type-compact">
              No registered vaults
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setOpen(false);
              commands.execute("command-palette:open", "vault:pick-and-set");
            }}
            className="gap-2 sat-type-compact"
          >
            <Icon name="folder" size={14} stroke={2} />
            Change vault…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolbarIconButton
        label="Settings"
        ariaLabel="Open settings"
        tooltipSide="top"
        onClick={() => commands.execute("app:open-settings")}
        className="h-8 w-8 shrink-0 hover:bg-[var(--sat-surface-3)]"
        icon={<Icon name="settings" size={14} stroke={2} />}
      />
    </div>
  );
}
