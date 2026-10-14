import type { FC } from "react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useRouter } from "@tanstack/react-router";
import {
  IconFolder,
  IconFolderPlus,
  IconTrash,
  IconX,
  IconCheck,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { Badge } from "@workspace/ui/components/ui/badge";
import type { VaultRegistryEntry } from "../types";

export interface VaultSwitcherModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentVaultPath?: string;
}

export const VaultSwitcherModal: FC<VaultSwitcherModalProps> = ({
  open,
  onOpenChange,
  currentVaultPath,
}) => {
  const router = useRouter();
  const [vaults, setVaults] = useState<VaultRegistryEntry[]>([]);
  const [isSwitching, setIsSwitching] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    invoke<VaultRegistryEntry[]>("list_vaults")
      .then((list) => {
        if (!cancelled) setVaults(list);
      })
      .catch((err) => {
        console.error("[VaultSwitcherModal] Failed to list vaults:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleSwitch = async (path: string) => {
    if (path === currentVaultPath) {
      onOpenChange(false);
      return;
    }
    setIsSwitching(true);
    try {
      await invoke("set_vault", { path });
      await router.invalidate();
      onOpenChange(false);
    } catch (err) {
      console.error("[VaultSwitcherModal] Failed to switch vault:", err);
    } finally {
      setIsSwitching(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      const chosen = await invoke<string | null>("open_vault_dialog");
      if (!chosen) return;
      setIsSwitching(true);
      await invoke("set_vault", { path: chosen });
      await router.invalidate();
      onOpenChange(false);
    } catch (err) {
      console.error("[VaultSwitcherModal] Failed to open folder:", err);
    } finally {
      setIsSwitching(false);
    }
  };

  const handleRemove = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await invoke<boolean>("remove_vault", { id });
      setVaults((prev) => prev.filter((v) => v.id !== id));
    } catch (err) {
      console.error("[VaultSwitcherModal] Failed to remove vault:", err);
    }
  };

  const formatLastOpened = (ts: number) => {
    if (!ts) return "Never opened";
    const d = new Date(ts * 1000);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) {
      return `Today at ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    }
    return d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-black/60 backdrop-blur-xs"
        showCloseButton={false}
        aria-label="Manage Vaults"
        className="flex h-[560px] w-[90vw] min-w-[540px] max-w-[680px] flex-col overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-2xl sm:max-w-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)]">
              <IconFolder size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--sat-text-primary)]">
                Manage Vaults
              </h2>
              <p className="text-xs text-[var(--sat-text-secondary)]">
                Switch between your existing vaults or open a new one
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            <IconX size={16} />
          </Button>
        </div>

        {/* Action Bar */}
        <div className="p-4 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] flex items-center justify-between shrink-0">
          <span className="text-xs text-[var(--sat-text-secondary)] font-medium">
            Registered Vaults ({vaults.length})
          </span>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleOpenFolder}
            disabled={isSwitching}
            className="gap-1.5"
          >
            <IconFolderPlus size={14} />
            Open Folder as Vault
          </Button>
        </div>

        {/* Vaults List */}
        <ScrollArea className="flex-1 min-h-0 bg-[var(--sat-surface-base)]">
          <div className="p-4 space-y-2">
            {vaults.map((vault) => {
              const isCurrent = vault.path === currentVaultPath;
              return (
                <div
                  key={vault.id}
                  className={`group relative flex items-center justify-between p-1 rounded-lg border transition-all ${
                    isCurrent
                      ? "bg-[var(--sat-surface-2)] border-[var(--sat-accent-primary)]/60 ring-1 ring-[var(--sat-accent-primary)]/20 shadow-xs"
                      : "bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-2)] hover:border-[var(--sat-layout-border)]"
                  }`}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => !isSwitching && handleSwitch(vault.path)}
                    disabled={isSwitching}
                    className="flex-1 justify-start h-auto p-2.5 flex items-start gap-3 min-w-0 text-left rounded-md"
                  >
                    <div className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-md bg-[var(--sat-surface-2)] text-[var(--sat-text-secondary)] border border-[var(--sat-layout-border)] shrink-0">
                      <IconFolder size={15} />
                    </div>
                    <div className="min-w-0 flex flex-col gap-0.5 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs text-[var(--sat-text-primary)] truncate">
                          {vault.name}
                        </span>
                        {isCurrent && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] px-1.5 py-0 font-medium gap-1 text-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)]/10 border-transparent"
                          >
                            <IconCheck size={10} />
                            Active
                          </Badge>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-[var(--sat-text-muted)] truncate">
                        {vault.path}
                      </span>
                      <span className="text-[10px] text-[var(--sat-text-muted)] mt-0.5">
                        {formatLastOpened(vault.last_opened)}
                      </span>
                    </div>
                  </Button>

                  {!isCurrent && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={(e) => handleRemove(e, vault.id)}
                      aria-label={`Remove ${vault.name} from list`}
                      className="opacity-0 group-hover:opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-state-destructive)] transition-opacity shrink-0 mr-2"
                    >
                      <IconTrash size={14} />
                    </Button>
                  )}
                </div>
              );
            })}

            {vaults.length === 0 && (
              <div className="p-8 text-center text-xs text-[var(--sat-text-muted)] italic">
                No vaults registered. Click &quot;Open Folder as Vault&quot; to begin.
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex items-center justify-between shrink-0">
          <span className="text-xs text-[var(--sat-text-muted)]">
            {isSwitching ? "Loading vault workspace…" : "Click any vault to open it."}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
