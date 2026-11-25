import { Icon } from "@workspace/ui/components/icons";
import { sashSeamClass } from "@workspace/ui/components/sash";
import { commandService } from "@workspace/commands";
import { basename } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useRef, useState } from "react";
import { useVaultSwitcher } from "../features/vault";
import { useViewServices } from "@workspace/views";
import { switchVaultOrchestrated } from "../shared/session";

/**
 * Vault footer at the bottom of the left dock: a compact switcher menu over
 * the registered vaults, plus a settings action. Mirrors Obsidian 1.14's
 * `.workspace-sidedock-vault-profile` row. Opening another folder as a vault
 * runs through the command palette rather than a dedicated modal.
 */
export function VaultProfile() {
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
      className={`flex h-10 shrink-0 items-center justify-between gap-1 ${sashSeamClass("top")} bg-[var(--sat-surface-2)] px-2`}
    >
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Switch vault (${name})`}
                    className="h-8 min-w-0 flex-1 justify-start gap-2 px-2 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                  />
                }
              >
                <Icon name="selector" size={14} stroke={2} />
                <span className="truncate sat-type-compact">{name}</span>
              </DropdownMenuTrigger>
            }
          />
          <TooltipContent side="top">
            <span className="sat-type-compact">{vaultPath}</span>
          </TooltipContent>
        </Tooltip>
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
              commandService.execute("command-palette:open", "vault:pick-and-set");
            }}
            className="gap-2 sat-type-compact"
          >
            <Icon name="folder" size={14} stroke={2} />
            Change vault…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Open settings"
              onClick={() => commandService.execute("app:open-settings")}
              className="h-8 w-8 shrink-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
            />
          }
        >
          <Icon name="settings" size={14} stroke={2} />
        </TooltipTrigger>
        <TooltipContent side="top">
          <span>Settings</span>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
