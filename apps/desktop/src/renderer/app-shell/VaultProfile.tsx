import { IconSelector, IconSettings } from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { basename } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useVaultUiStore } from "../shared";

/**
 * Vault footer at the bottom of the left dock: the current vault name opens
 * the existing switcher, plus a settings action. Mirrors Obsidian 1.14's
 * `.workspace-sidedock-vault-profile` row.
 */
export function VaultProfile() {
  const vaultPath = useVaultUiStore((s) => s.vaultPath);
  if (!vaultPath) return null;
  const name = basename(vaultPath);

  return (
    <div
      data-vault-profile=""
      className="flex h-10 shrink-0 items-center justify-between gap-1 border-t border-[var(--sat-layout-divider,var(--sat-layout-border))] bg-[var(--sat-surface-2)] px-2"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              aria-label={`Switch vault (${name})`}
              onClick={() => commandService.execute("vault:switch")}
              className="h-8 min-w-0 flex-1 justify-start gap-2 px-2 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
            />
          }
        >
          <IconSelector size={14} stroke={2} />
          <span className="truncate sat-type-compact">{name}</span>
        </TooltipTrigger>
        <TooltipContent side="top">
          <span className="sat-type-compact">{vaultPath}</span>
        </TooltipContent>
      </Tooltip>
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
          <IconSettings size={14} stroke={2} />
        </TooltipTrigger>
        <TooltipContent side="top">
          <span>Settings</span>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
