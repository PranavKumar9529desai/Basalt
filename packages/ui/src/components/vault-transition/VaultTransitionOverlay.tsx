import type { FC } from "react";
import { BasaltMark } from "../brand/BasaltMark";

export interface VaultTransitionOverlayProps {
  isOpen: boolean;
  vaultName?: string | null;
}

/**
 * Fullscreen loading veil displayed during vault switching and initialization.
 * Automatically cleared and wiped by `runWorkspaceReveal`.
 */
export const VaultTransitionOverlay: FC<VaultTransitionOverlayProps> = ({
  isOpen,
  vaultName,
}) => {
  if (!isOpen) return null;

  return (
    <div
      id="basalt-vault-transition-overlay"
      aria-live="assertive"
      aria-label="Changing vault"
      className="fixed inset-0 z-[99990] flex flex-col items-center justify-center bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none pointer-events-auto"
      style={{ willChange: "opacity" }}
    >
      <div className="relative flex flex-col items-center gap-5 animate-in fade-in zoom-in-95 duration-200">
        <div className="relative flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-[var(--sat-accent-primary)]/20 blur-2xl animate-pulse" />
          <BasaltMark size="2xl" className="relative drop-shadow-lg" />
        </div>
        <div className="flex flex-col items-center gap-1.5 text-center px-4">
          <h2 className="text-base font-medium tracking-tight text-[var(--sat-text-primary)]">
            {vaultName ? `Opening ${vaultName}` : "Changing Vault"}
          </h2>
          <div className="flex items-center gap-2 text-xs text-[var(--sat-text-muted)]">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--sat-accent-primary)] animate-ping" />
            <span>Loading workspace and notes…</span>
          </div>
        </div>
      </div>
    </div>
  );
};
